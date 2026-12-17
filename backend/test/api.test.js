// End-to-end API tests against a real Postgres database (TEST_DATABASE_URL), local auth mode.
// The database is reset and re-seeded before the run.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import request from 'supertest';

const DB = process.env.TEST_DATABASE_URL;
if (!DB) throw new Error('Set TEST_DATABASE_URL to an empty test database (it gets wiped).');
process.env.DATABASE_URL = DB;

const { PrismaClient } = await import('@prisma/client');
const { createApp } = await import('../src/app.js');
const { hashAccessCode } = await import('../src/lib/access-code.js');

const prisma = new PrismaClient();
const cfg = { authMode: 'local', nodeEnv: 'test', jwtSecret: 'test-secret-test-secret-test-secret!!', corsOrigins: [], adminPhones: ['0700000009'] };
const env = { CUSTOMER_ACCESS_CODE_HASH: await hashAccessCode('246810'), ADMIN_ACCESS_CODE_HASH: await hashAccessCode('135790') };
const app = createApp({ prisma, cfg, env, rateLimits: false });
const api = () => request(app);

let customer, admin, catalog, places;
const auth = (t) => ({ Authorization: 'Bearer ' + t });
const asAdmin = () => ({ ...auth(admin.token), 'x-access-proof': admin.proof });
let codeN = 0;
const mpesa = () => 'TST' + String(++codeN).padStart(6, '0') + 'X';

const openAllDay = () => prisma.storeHours.updateMany({ data: { opensAt: '00:00', closesAt: '24:00', closed: false } });
const sizeOf = (slug, size) => catalog.categories.flatMap((c) => c.products).find((p) => p.slug === slug).sizes.find((s) => s.size === size);

// Sign-in step (Supabase in production, /dev/signup here), then the profile step with date of birth.
async function signup(phone, dob = '1995-05-05', name = 'Test User') {
  const cred = await api().post('/api/auth/dev/signup').send({ phone, password: 'password123' });
  if (cred.status !== 201) return cred;
  const r = await api().post('/api/auth/profile').set(auth(cred.body.token)).send({ name, dateOfBirth: dob });
  r.token = cred.body.token;
  return r;
}

before(async () => {
  // Wipe only a database whose name ends in _test, then apply migrations from scratch.
  if (!/_test(\?|$)/.test(new URL(DB).pathname + new URL(DB).search)) throw new Error('TEST_DATABASE_URL must point at a database named *_test');
  await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS public CASCADE');
  await prisma.$executeRawUnsafe('CREATE SCHEMA public');
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: DB }, stdio: 'pipe' });
  execSync('node prisma/seed.js', { env: { ...process.env, DATABASE_URL: DB }, stdio: 'pipe' });
  await openAllDay();
  const c = await signup('0711111111');
  customer = { token: c.token, user: c.body.user };
  await api().post('/api/auth/access-code').set(auth(customer.token)).send({ code: '246810' }).expect(200);
  const a = await signup('0700000009', '1990-01-01', 'Lakson');
  admin = { token: a.token, user: a.body.user };
  admin.proof = (await api().post('/api/auth/admin-code').set(auth(admin.token)).send({ code: '135790' }).expect(200)).body.proof;
  catalog = (await api().get('/api/catalog').expect(200)).body;
  places = (await api().get('/api/places').expect(200)).body;
});
after(() => prisma.$disconnect());

test('catalog: 12 products in 3 sizes, bundles first-class with anchors, no buy prices', async () => {
  const products = catalog.categories.flatMap((c) => c.products);
  assert.equal(products.length, 12);
  assert.ok(products.every((p) => p.sizes.length === 3));
  const jam = products.find((p) => p.slug === 'jameson-original');
  assert.deepEqual(jam.sizes.map((s) => [s.label, s.priceKes]), [['Quarter', 1040], ['Half', 1910], ['Mzinga', 2900]]);
  assert.equal(jam.fromPriceKes, 1040);
  assert.equal(catalog.bundles.length, 5);
  const wn = catalog.bundles.find((b) => b.slug === 'whiskey-night');
  assert.deepEqual([wn.priceKes, wn.separateKes, wn.saveKes, wn.savePct], [3600, 4050, 450, 11]);
  assert.doesNotMatch(JSON.stringify(catalog), /buyPrice|stockQty/);
});

test('places: 26 Kabu Eats places with server-computed fee', async () => {
  assert.equal(places.length, 26);
  const kapken = places.find((p) => p.name === 'Kapken');
  assert.equal(kapken.deliveryFeeKes, 33);
  assert.equal(places.find((p) => p.name === 'Monarch').deliveryFeeKes, 120);
});

test('profile: under 18 refused on the server, logged, sign-in removed', async () => {
  const today = new Date();
  const r = await signup('0722222222', `${today.getUTCFullYear() - 17}-01-01`);
  assert.equal(r.status, 403);
  assert.equal(await prisma.user.count({ where: { phone: '+254722222222' } }), 0);
  assert.equal(await prisma.localCredential.count({ where: { phone: '+254722222222' } }), 0);
  assert.equal(await prisma.auditLog.count({ where: { action: 'signup.underage' } }), 1);
});

test('accounts: phone format, duplicates, sign-in, /me steps', async () => {
  assert.equal((await signup('12345')).status, 400);
  assert.equal((await signup('+254 711 111 111')).status, 409);
  const ok = await api().post('/api/auth/dev/login').send({ phone: '0711 111 111', password: 'password123' }).expect(200);
  const me = (await api().get('/api/auth/me').set(auth(ok.body.token)).expect(200)).body;
  assert.equal(me.user.phone, '+254711111111');
  assert.equal(me.user.role, 'CUSTOMER');
  assert.deepEqual(me.needs, { profile: false, accessCode: false, adminCode: false });
  await api().post('/api/auth/dev/login').send({ phone: '0711111111', password: 'nope-nope' }).expect(401);
  await api().post('/api/auth/dev/login').send({ phone: '0799999999', password: 'password123' }).expect(401);
  await api().get('/api/auth/me').expect(401);
  await api().get('/api/auth/me').set(auth('not-a-token')).expect(401);
  // Signed in but no profile yet: /me says so and orders are refused.
  const cred = (await api().post('/api/auth/dev/signup').send({ phone: '0755555555', password: 'password123' }).expect(201)).body;
  assert.equal((await api().get('/api/auth/me').set(auth(cred.token))).body.needs.profile, true);
  assert.equal((await api().get('/api/orders').set(auth(cred.token))).body.error.code, 'PROFILE_REQUIRED');
  await api().post('/api/auth/profile').set(auth(customer.token)).send({ name: 'Again', dateOfBirth: '1990-01-01' }).expect(409);
});

test('access code: wrong code refused, account locked after 8 wrong tries', async () => {
  const u = await signup('0766666666');
  assert.equal((await api().get('/api/auth/me').set(auth(u.token))).body.needs.accessCode, true);
  for (let i = 0; i < 8; i++) await api().post('/api/auth/access-code').set(auth(u.token)).send({ code: '000000' }).expect(400);
  const locked = await api().post('/api/auth/access-code').set(auth(u.token)).send({ code: '246810' });
  assert.equal(locked.status, 429);
});

test('admin code: admins need the code proof for this sign-in; customers cannot get one', async () => {
  const r = await api().get('/api/admin/orders').set(auth(admin.token));
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'ADMIN_CODE_REQUIRED');
  await api().get('/api/admin/orders').set({ ...auth(admin.token), 'x-access-proof': admin.proof.replace(/.$/, 'x') }).expect(403);
  await api().get('/api/admin/orders').set(asAdmin()).expect(200);
  // A new sign-in is a new session: the old proof no longer works.
  const again = (await api().post('/api/auth/dev/login').send({ phone: '0700000009', password: 'password123' })).body.token;
  await api().get('/api/admin/orders').set({ ...auth(again), 'x-access-proof': admin.proof }).expect(403);
  await api().post('/api/auth/admin-code').set(auth(customer.token)).send({ code: '135790' }).expect(403);
  assert.equal((await api().get('/api/auth/me').set(auth(again))).body.needs.adminCode, true);
});

test('quote: server prices the cart; app prices are ignored', async () => {
  const kapken = places.find((p) => p.name === 'Kapken');
  const q = await api().post('/api/quote').send({
    fulfilment: 'DELIVERY', placeId: kapken.id,
    items: [{ type: 'single', productSizeId: sizeOf('jameson-original', 'MZINGA').id, qty: 2, priceKes: 1 },
      { type: 'bundle', bundleId: catalog.bundles.find((b) => b.slug === 'cane-trio').id, qty: 1 }]
  }).expect(200);
  assert.equal(q.body.subtotalKes, 2 * 2900 + 820);
  assert.equal(q.body.deliveryFeeKes, 33);
  assert.equal(q.body.serviceFeeKes, 0);
  assert.equal(q.body.totalKes, 5800 + 820 + 33);
  assert.equal(q.body.canOrder, true);
  assert.doesNotMatch(JSON.stringify(q.body), /Buy/);
});

test('quote: stock counts bundle bottles and singles together', async () => {
  const kcq = sizeOf('kc-smooth', 'QUARTER').id; // 12 in stock
  const trio = catalog.bundles.find((b) => b.slug === 'cane-trio').id;
  const q = await api().post('/api/quote').send({ fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: kcq, qty: 10 }, { type: 'bundle', bundleId: trio, qty: 3 }] }).expect(200);
  assert.equal(q.body.canOrder, false);
  assert.equal(q.body.problems[0].code, 'OUT_OF_STOCK');
});

test('order: needs sign-in, access code, valid M-Pesa code and ID-check consent', async () => {
  const body = { fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: sizeOf('dallas-gin', 'HALF').id, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true };
  await api().post('/api/orders').send(body).expect(401);
  const fresh = await signup('0733333333');
  const r1 = await api().post('/api/orders').set(auth(fresh.token)).send(body);
  assert.equal(r1.status, 403);
  assert.equal(r1.body.error.code, 'ACCESS_CODE_REQUIRED');
  await api().post('/api/auth/access-code').set(auth(fresh.token)).send({ code: '000000' }).expect(400);
  const r2 = await api().post('/api/orders').set(auth(customer.token)).send({ ...body, mpesaCode: 'BAD' });
  assert.equal(r2.body.error.code, 'MPESA_CODE_INVALID');
  await api().post('/api/orders').set(auth(customer.token)).send({ ...body, agreedIdCheck: false }).expect(400);
});

test('order: same M-Pesa code cannot pay for two orders', async () => {
  const code = mpesa();
  const body = { fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: sizeOf('dallas-gin', 'HALF').id, qty: 1 }], mpesaCode: code.toLowerCase(), agreedIdCheck: true };
  await api().post('/api/orders').set(auth(customer.token)).send(body).expect(201);
  const r = await api().post('/api/orders').set(auth(customer.token)).send({ ...body, mpesaCode: code });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'MPESA_CODE_USED');
});

test('order: blocked outside legal hours, after licence expiry and in showcase mode', async () => {
  const body = () => ({ fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: sizeOf('dallas-gin', 'HALF').id, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true });
  try {
    await prisma.storeHours.updateMany({ data: { closed: true } });
    let r = await api().post('/api/orders').set(auth(customer.token)).send(body());
    assert.equal(r.status, 409); assert.equal(r.body.error.code, 'STORE_CLOSED');
    assert.equal((await api().get('/api/store')).body.canOrder, false);
    await openAllDay();

    await prisma.storeSettings.update({ where: { id: 1 }, data: { licenceExpiry: new Date('2020-01-01T00:00:00Z') } });
    r = await api().post('/api/orders').set(auth(customer.token)).send(body());
    assert.equal(r.body.error.code, 'LICENCE_INVALID');
    await prisma.storeSettings.update({ where: { id: 1 }, data: { licenceExpiry: new Date('2027-06-30T00:00:00Z') } });

    await prisma.storeSettings.update({ where: { id: 1 }, data: { salesMode: 'SHOWCASE' } });
    r = await api().post('/api/orders').set(auth(customer.token)).send(body());
    assert.equal(r.body.error.code, 'SHOWCASE_MODE');
  } finally {
    await openAllDay();
    await prisma.storeSettings.update({ where: { id: 1 }, data: { salesMode: 'DELIVERY', licenceExpiry: new Date('2027-06-30T00:00:00Z') } });
  }
});

test('order: blocked place refused', async () => {
  const p = places.find((x) => x.name === 'Lexi');
  await prisma.place.update({ where: { id: p.id }, data: { blocked: true, blockReason: 'test' } });
  const r = await api().post('/api/orders').set(auth(customer.token)).send({ fulfilment: 'DELIVERY', placeId: p.id, items: [{ type: 'single', productSizeId: sizeOf('dallas-gin', 'HALF').id, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.details.problems[0].code, 'PLACE_BLOCKED');
  await prisma.place.update({ where: { id: p.id }, data: { blocked: false, blockReason: null } });
});

test('customers cannot use admin routes; attempt is logged', async () => {
  await api().get('/api/admin/orders').set(auth(customer.token)).expect(403);
  assert.ok(await prisma.auditLog.count({ where: { action: 'admin.denied' } }) >= 1);
});

test('full delivery: place, match (stock down once), pack, rider, on the way, ID check passes', async () => {
  const kapken = places.find((p) => p.name === 'Kapken');
  const jm = sizeOf('jameson-original', 'MZINGA').id, hu = sizeOf('hunters-choice', 'MZINGA').id;
  const wn = catalog.bundles.find((b) => b.slug === 'whiskey-night').id;
  const stock = async (id) => (await prisma.productSize.findUnique({ where: { id } })).stockQty;
  const [jm0, hu0] = [await stock(jm), await stock(hu)];

  const o = (await api().post('/api/orders').set(auth(customer.token)).send({
    fulfilment: 'DELIVERY', placeId: kapken.id, room: 'B4', floor: '2', dropOff: 'GATE',
    items: [{ type: 'bundle', bundleId: wn, qty: 1 }, { type: 'single', productSizeId: jm, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true
  }).expect(201)).body;
  assert.equal(o.status, 'PLACED');
  assert.equal(o.totalKes, 3600 + 2900 + 33);
  assert.equal(await stock(jm), jm0, 'stock untouched until payment is matched');

  const A = (path, body) => api().post(`/api/admin/orders/${o.id}${path}`).set(asAdmin()).send(body);
  await A('/status', { to: 'PACKING' }).expect(409); // can't pack before payment
  const m = await A('/payment', { action: 'match' }).expect(200);
  assert.equal(m.body.status, 'PAID');
  assert.equal(await stock(jm), jm0 - 2); // 1 single + 1 in bundle
  assert.equal(await stock(hu), hu0 - 1);
  await A('/payment', { action: 'match' }).expect(409); // never twice
  assert.equal(await stock(jm), jm0 - 2);

  await A('/status', { to: 'PACKING' }).expect(200);
  await A('/status', { to: 'ON_THE_WAY' }).expect(409); // rider first
  let mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'PREPARING');
  await A('/rider', { name: 'Kevin', phone: '0745 000 111' }).expect(200);
  mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'PREPARING');
  assert.equal(mine.rider, null, 'rider hidden until on the way');
  await A('/status', { to: 'ON_THE_WAY' }).expect(200);
  mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'ON_THE_WAY');
  assert.deepEqual(mine.rider, { name: 'Kevin', phone: '+254745000111' });
  assert.doesNotMatch(JSON.stringify(mine), /unitBuy|RIDER_ASSIGNED|internal/);

  const d = await A('/handover', { result: 'PASSED' }).expect(200);
  assert.equal(d.body.status, 'DELIVERED');
  assert.equal(d.body.checks.length, 1);
  assert.ok(await prisma.auditLog.count({ where: { entityId: o.id, action: 'payment.match' } }) === 1);
});

test('refused at the door: logged, stock returned, customer sees Not delivered', async () => {
  const kapken = places.find((p) => p.name === 'Kapken');
  const sz = sizeOf('torrero-liqueur', 'QUARTER').id;
  const before = (await prisma.productSize.findUnique({ where: { id: sz } })).stockQty;
  const o = (await api().post('/api/orders').set(auth(customer.token)).send({ fulfilment: 'DELIVERY', placeId: kapken.id, items: [{ type: 'single', productSizeId: sz, qty: 2 }], mpesaCode: mpesa(), agreedIdCheck: true }).expect(201)).body;
  const A = (path, body) => api().post(`/api/admin/orders/${o.id}${path}`).set(asAdmin()).send(body);
  await A('/payment', { action: 'match' }).expect(200);
  await A('/status', { to: 'PACKING' }).expect(200);
  await A('/rider', { name: 'Kevin', phone: '0745000111' }).expect(200);
  await A('/status', { to: 'ON_THE_WAY' }).expect(200);
  await A('/handover', { result: 'INTOXICATED', notes: 'Customer clearly drunk' }).expect(200);
  const mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'NOT_DELIVERED');
  assert.equal((await prisma.productSize.findUnique({ where: { id: sz } })).stockQty, before);
  assert.equal(await prisma.auditLog.count({ where: { entityId: o.id, action: 'handover.refused' } }), 1);
  assert.equal(await prisma.deliveryCheck.count({ where: { orderId: o.id, result: 'INTOXICATED' } }), 1);
});

test('pickup: ready for pickup, ID at counter; rejected payment shows Payment problem', async () => {
  const sz = sizeOf('dallas-brandy', 'MZINGA').id;
  const o = (await api().post('/api/orders').set(auth(customer.token)).send({ fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: sz, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true }).expect(201)).body;
  assert.equal(o.deliveryFeeKes, 0);
  const A = (path, body) => api().post(`/api/admin/orders/${o.id}${path}`).set(asAdmin()).send(body);
  await A('/payment', { action: 'reject', reason: 'No such code on till statement' }).expect(200);
  let mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'PAYMENT_PROBLEM');
  assert.doesNotMatch(JSON.stringify(mine), /till statement/, 'staff reason stays internal');
  await A('/payment', { action: 'match' }).expect(200); // staff found it later
  await A('/status', { to: 'PACKING' }).expect(200);
  await A('/rider', { name: 'Rider', phone: '0745000111' }).expect(409);
  await A('/status', { to: 'READY_FOR_PICKUP' }).expect(200);
  await A('/handover', { result: 'PASSED' }).expect(200);
  mine = (await api().get(`/api/orders/${o.id}`).set(auth(customer.token))).body;
  assert.equal(mine.status, 'COLLECTED');
});

test('stock race: two orders for the last bottle; only the first match succeeds', async () => {
  const sz = sizeOf('kc-coconut', 'HALF').id;
  await prisma.productSize.update({ where: { id: sz }, data: { stockQty: 1 } });
  const place = () => api().post('/api/orders').set(auth(customer.token)).send({ fulfilment: 'PICKUP', items: [{ type: 'single', productSizeId: sz, qty: 1 }], mpesaCode: mpesa(), agreedIdCheck: true }).expect(201);
  const [a, b] = [(await place()).body, (await place()).body];
  const res = await Promise.all([a, b].map((o) => api().post(`/api/admin/orders/${o.id}/payment`).set(asAdmin()).send({ action: 'match' })));
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await prisma.productSize.findUnique({ where: { id: sz } })).stockQty, 0);
});

test('customers only see their own orders', async () => {
  const other = await signup('0744444444');
  await api().post('/api/auth/access-code').set(auth(other.token)).send({ code: '246810' }).expect(200);
  const mineList = (await api().get('/api/orders').set(auth(customer.token)).expect(200)).body;
  assert.ok(mineList.length > 0);
  await api().get(`/api/orders/${mineList[0].id}`).set(auth(other.token)).expect(404);
  assert.deepEqual((await api().get('/api/orders').set(auth(other.token))).body, []);
});

test('admin: edit price and stock per size; catalog and anchors follow; audit written', async () => {
  const s = sizeOf('jameson-original', 'MZINGA');
  const r = await api().patch(`/api/admin/sizes/${s.id}`).set(asAdmin()).send({ sellPriceKes: 3100, stockDelta: 5 }).expect(200);
  assert.equal(r.body.sellPriceKes, 3100);
  const cat = (await api().get('/api/catalog')).body;
  const wn = cat.bundles.find((b) => b.slug === 'whiskey-night');
  assert.equal(wn.separateKes, 3100 + 1150);
  assert.ok(await prisma.auditLog.count({ where: { action: 'size.update', entityId: String(s.id) } }) === 1);
  await api().patch(`/api/admin/sizes/${s.id}`).set(asAdmin()).send({ stockDelta: -100000 }).expect(400);
  await api().patch(`/api/admin/sizes/${s.id}`).set(asAdmin()).send({ sellPriceKes: -5 }).expect(400);
});

test('admin: create bundle and change settings; min age never below 18', async () => {
  const items = [{ productSizeId: sizeOf('dallas-gin', 'MZINGA').id, qty: 1 }, { productSizeId: sizeOf('dallas-brandy', 'MZINGA').id, qty: 1 }];
  const b = await api().post('/api/admin/bundles').set(asAdmin()).send({ name: 'Dallas Duo', slug: 'dallas-duo', priceKes: 1300, items }).expect(201);
  assert.deepEqual([b.body.separateKes, b.body.saveKes], [1400, 100]);
  assert.ok((await api().get('/api/catalog')).body.bundles.some((x) => x.slug === 'dallas-duo'));
  await api().patch('/api/admin/settings').set(asAdmin()).send({ minAge: 16 }).expect(400);
  const s = await api().patch('/api/admin/settings').set(asAdmin()).send({ serviceFeeKes: 10, licenceNo: 'NKR/123', licenceExpiry: '2027-12-31' }).expect(200);
  assert.equal(s.body.licence.valid, true);
  assert.equal(s.body.accessCodeHash, undefined);
  const q = await api().post('/api/quote').send({ fulfilment: 'PICKUP', items: items.map((i) => ({ type: 'single', ...i })) }).expect(200);
  assert.equal(q.body.serviceFeeKes, 10);
  await api().patch('/api/admin/settings').set(asAdmin()).send({ serviceFeeKes: 0 }).expect(200);
});

test('admin: hours must cover all 7 days', async () => {
  await api().put('/api/admin/hours').set(asAdmin()).send([{ weekday: 0, opensAt: '10:00', closesAt: '24:00', closed: false }]).expect(400);
  const week = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opensAt: '00:00', closesAt: '24:00', closed: false }));
  await api().put('/api/admin/hours').set(asAdmin()).send(week).expect(200);
  await api().put('/api/admin/hours').set(asAdmin()).send(week.map((w) => ({ ...w, closesAt: '25:00' }))).expect(400);
});
