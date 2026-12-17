// Admin API (/api/admin). Every route needs role ADMIN; every change is written to the audit log.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { h, bad, notFound, conflict } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { loadStore, licenceState, orderingBlocks } from '../lib/settings.js';
import { toMinutes } from '../domain/hours.js';
import { customerStatus } from '../domain/status.js';
import { bundleAnchor, bundleAvailable } from '../domain/bundles.js';
import { SIZE_INFO, bundleInclude } from '../services/catalog.js';
import { matchPayment, rejectPayment, assignRider, moveOrder, recordHandover, orderInclude } from '../services/orders.js';
import { meView } from './auth.js';

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const kes = z.number().int().min(0).max(1_000_000);
const hhmm = z.string().refine((v) => { try { toMinutes(v); return true; } catch { return false; } }, 'Use HH:MM (24h)');

const adminOrderView = (o) => ({ ...o, customerStatus: customerStatus(o) });

export function adminRoutes({ prisma }) {
  const r = Router();

  // ---------- Dashboard ----------
  r.get('/dashboard', h(async (_req, res) => {
    const store = await loadStore(prisma);
    const [byStatus, lowStock] = await Promise.all([
      prisma.order.groupBy({ by: ['status'], _count: true }),
      prisma.$queryRaw`SELECT ps.id, p.name, ps.size, ps."stockQty", ps."lowStockAt" FROM "ProductSize" ps JOIN "Product" p ON p.id = ps."productId"
                       WHERE ps.active AND p.active AND ps."stockQty" <= ps."lowStockAt" ORDER BY ps."stockQty" ASC`
    ]);
    const lic = licenceState(store.settings);
    const alerts = [];
    if (!lic.valid) alerts.push({ level: 'red', code: 'LICENCE_INVALID', message: 'Licence missing or expired: ordering is blocked.' });
    else if (lic.daysLeft <= 14) alerts.push({ level: 'red', code: 'LICENCE_EXPIRING', message: `Licence expires in ${lic.daysLeft} day(s).` });
    if (lowStock.length) alerts.push({ level: 'amber', code: 'LOW_STOCK', message: `${lowStock.length} size(s) low on stock.` });
    res.json({
      ordersByStatus: Object.fromEntries(byStatus.map((x) => [x.status, x._count])),
      lowStock, alerts, canOrder: orderingBlocks(store).length === 0, blocks: orderingBlocks(store)
    });
  }));

  // ---------- Orders ----------
  r.get('/orders', h(async (req, res) => {
    const q = z.object({ status: z.string().optional(), take: z.coerce.number().int().min(1).max(200).default(50) }).parse(req.query);
    const where = q.status ? { status: { in: q.status.split(',') } } : {};
    const orders = await prisma.order.findMany({
      where, take: q.take, orderBy: { createdAt: 'desc' },
      include: { ...orderInclude, user: { select: { id: true, name: true, phone: true } } }
    });
    res.json(orders.map(adminOrderView));
  }));

  r.get('/orders/:id', h(async (req, res) => {
    const o = await prisma.order.findUnique({ where: { id: uuid.parse(req.params.id) }, include: { ...orderInclude, user: { select: { id: true, name: true, phone: true, dateOfBirth: true } } } });
    if (!o) throw notFound('Order not found.');
    res.json(adminOrderView(o));
  }));

  r.post('/orders/:id/payment', h(async (req, res) => {
    const b = z.discriminatedUnion('action', [
      z.object({ action: z.literal('match') }),
      z.object({ action: z.literal('reject'), reason: z.string().trim().min(3).max(200) })
    ]).parse(req.body);
    const oid = uuid.parse(req.params.id);
    const o = b.action === 'match' ? await matchPayment(prisma, req.user, oid) : await rejectPayment(prisma, req.user, oid, b.reason);
    res.json(adminOrderView(o));
  }));

  r.post('/orders/:id/status', h(async (req, res) => {
    const { to } = z.object({ to: z.enum(['PACKING', 'READY_FOR_PICKUP', 'ON_THE_WAY', 'CANCELLED']) }).parse(req.body);
    res.json(adminOrderView(await moveOrder(prisma, req.user, uuid.parse(req.params.id), to)));
  }));

  r.post('/orders/:id/rider', h(async (req, res) => {
    const b = z.object({ name: z.string().trim().min(2).max(60), phone: z.string() }).parse(req.body);
    res.json(adminOrderView(await assignRider(prisma, req.user, uuid.parse(req.params.id), b)));
  }));

  r.post('/orders/:id/handover', h(async (req, res) => {
    const b = z.object({
      result: z.enum(['PASSED', 'NO_ID', 'UNDER_AGE', 'INTOXICATED', 'NO_ONE_HOME']),
      notes: z.string().trim().max(300).optional()
    }).parse(req.body);
    res.json(adminOrderView(await recordHandover(prisma, req.user, uuid.parse(req.params.id), b)));
  }));

  // ---------- Products and sizes (price and stock per size) ----------
  r.get('/products', h(async (_req, res) => {
    res.json(await prisma.product.findMany({ orderBy: [{ categoryId: 'asc' }, { sortOrder: 'asc' }], include: { category: true, sizes: { orderBy: { size: 'asc' } } } }));
  }));

  const productBody = z.object({
    categoryId: id, name: z.string().trim().min(2).max(80), slug: z.string().regex(/^[a-z0-9-]{2,60}$/),
    kind: z.string().trim().max(40), abv: z.number().min(0).max(99), description: z.string().max(1000).optional(),
    imageUrl: z.string().url().nullable().optional(), videoUrl: z.string().url().nullable().optional(),
    sortOrder: z.number().int().optional(), active: z.boolean().optional()
  });

  r.post('/products', h(async (req, res) => {
    const b = productBody.parse(req.body);
    const p = await prisma.$transaction(async (tx) => {
      const p = await tx.product.create({ data: b });
      await audit(tx, req.user.id, 'product.create', 'product', p.id, b);
      return p;
    });
    res.status(201).json(p);
  }));

  r.patch('/products/:id', h(async (req, res) => {
    const b = productBody.partial().parse(req.body);
    const pid = id.parse(req.params.id);
    const p = await prisma.$transaction(async (tx) => {
      const before = await tx.product.findUnique({ where: { id: pid } });
      if (!before) throw notFound('Product not found.');
      const p = await tx.product.update({ where: { id: pid }, data: b });
      await audit(tx, req.user.id, 'product.update', 'product', pid, { changes: b });
      return p;
    });
    res.json(p);
  }));

  const sizeBody = z.object({
    sellPriceKes: kes.optional(), buyPriceKes: kes.optional(), stockQty: z.number().int().min(0).max(100000).optional(),
    lowStockAt: z.number().int().min(0).max(1000).optional(), active: z.boolean().optional()
  });

  // Add a size to a product, or replace its values (upsert by product + size).
  r.put('/products/:id/sizes/:size', h(async (req, res) => {
    const pid = id.parse(req.params.id);
    const size = z.enum(['QUARTER', 'HALF', 'MZINGA']).parse(req.params.size);
    const b = sizeBody.required({ sellPriceKes: true, buyPriceKes: true }).parse(req.body);
    const s = await prisma.$transaction(async (tx) => {
      if (!(await tx.product.findUnique({ where: { id: pid } }))) throw notFound('Product not found.');
      const s = await tx.productSize.upsert({
        where: { productId_size: { productId: pid, size } },
        create: { productId: pid, size, volumeMl: SIZE_INFO[size].ml, ...b },
        update: b
      });
      await audit(tx, req.user.id, 'size.upsert', 'productSize', s.id, { productId: pid, size, ...b });
      return s;
    });
    res.json(s);
  }));

  r.patch('/sizes/:id', h(async (req, res) => {
    const sid = id.parse(req.params.id);
    const b = sizeBody.extend({ stockDelta: z.number().int().min(-100000).max(100000).optional() }).parse(req.body);
    if (b.stockDelta !== undefined && b.stockQty !== undefined) throw bad('STOCK_BOTH', 'Send stockQty or stockDelta, not both.');
    const s = await prisma.$transaction(async (tx) => {
      const before = await tx.productSize.findUnique({ where: { id: sid } });
      if (!before) throw notFound('Size not found.');
      const { stockDelta, ...data } = b;
      if (stockDelta !== undefined) {
        if (before.stockQty + stockDelta < 0) throw bad('STOCK_NEGATIVE', 'Stock cannot go below zero.');
        data.stockQty = { increment: stockDelta };
      }
      const s = await tx.productSize.update({ where: { id: sid }, data });
      const changes = Object.fromEntries(Object.keys(b).map((k) => [k, { from: before[k === 'stockDelta' ? 'stockQty' : k], to: k === 'stockDelta' ? s.stockQty : s[k] }]));
      await audit(tx, req.user.id, 'size.update', 'productSize', sid, changes);
      return s;
    });
    res.json(s);
  }));

  // ---------- Categories ----------
  r.get('/categories', h(async (_req, res) => res.json(await prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }))));
  r.post('/categories', h(async (req, res) => {
    const b = z.object({ name: z.string().trim().min(2).max(40), slug: z.string().regex(/^[a-z0-9-]{2,40}$/), sortOrder: z.number().int().optional() }).parse(req.body);
    const c = await prisma.category.create({ data: b });
    await audit(prisma, req.user.id, 'category.create', 'category', c.id, b);
    res.status(201).json(c);
  }));
  r.patch('/categories/:id', h(async (req, res) => {
    const b = z.object({ name: z.string().trim().min(2).max(40).optional(), sortOrder: z.number().int().optional(), active: z.boolean().optional() }).parse(req.body);
    const cid = id.parse(req.params.id);
    const c = await prisma.category.update({ where: { id: cid }, data: b });
    await audit(prisma, req.user.id, 'category.update', 'category', cid, b);
    res.json(c);
  }));

  // ---------- Bundles (price set by admin; anchor and saving computed here) ----------
  const withAnchor = (b) => ({ ...b, ...bundleAnchor(b), available: bundleAvailable(b) });

  r.get('/bundles', h(async (_req, res) => {
    const list = await prisma.bundle.findMany({ orderBy: { sortOrder: 'asc' }, include: bundleInclude });
    res.json(list.map(withAnchor));
  }));

  const bundleBody = z.object({
    name: z.string().trim().min(2).max(60), slug: z.string().regex(/^[a-z0-9-]{2,60}$/), priceKes: kes.refine((v) => v > 0),
    description: z.string().max(500).optional(), imageUrl: z.string().url().nullable().optional(),
    sortOrder: z.number().int().optional(), active: z.boolean().optional(),
    items: z.array(z.object({ productSizeId: id, qty: z.number().int().min(1).max(12) })).min(1).max(10)
  });

  async function checkBundle(tx, b) {
    const ids = b.items.map((i) => i.productSizeId);
    if (new Set(ids).size !== ids.length) throw bad('BUNDLE_DUPLICATE', 'Each bottle size can appear once; raise its qty instead.');
    const found = await tx.productSize.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw bad('BUNDLE_ITEM_UNKNOWN', 'One of the bottles in this bundle does not exist.');
  }

  r.post('/bundles', h(async (req, res) => {
    const b = bundleBody.parse(req.body);
    const out = await prisma.$transaction(async (tx) => {
      await checkBundle(tx, b);
      const { items, ...data } = b;
      const created = await tx.bundle.create({ data: { ...data, items: { create: items } }, include: bundleInclude });
      await audit(tx, req.user.id, 'bundle.create', 'bundle', created.id, b);
      return created;
    });
    res.status(201).json(withAnchor(out));
  }));

  r.patch('/bundles/:id', h(async (req, res) => {
    const bid = id.parse(req.params.id);
    const b = bundleBody.partial().parse(req.body);
    const out = await prisma.$transaction(async (tx) => {
      if (!(await tx.bundle.findUnique({ where: { id: bid } }))) throw notFound('Bundle not found.');
      const { items, ...data } = b;
      if (items) {
        await checkBundle(tx, { items });
        await tx.bundleItem.deleteMany({ where: { bundleId: bid } });
        await tx.bundleItem.createMany({ data: items.map((i) => ({ ...i, bundleId: bid })) });
      }
      const u = await tx.bundle.update({ where: { id: bid }, data, include: bundleInclude });
      await audit(tx, req.user.id, 'bundle.update', 'bundle', bid, b);
      return u;
    });
    const a = withAnchor(out);
    res.json({ ...a, warning: a.priceKes >= a.separateKes ? 'Bundle price is not below the separate price, so customers save nothing.' : undefined });
  }));

  // ---------- Places (Kabu Eats list) ----------
  r.get('/places', h(async (_req, res) => res.json(await prisma.place.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }))));
  const placeBody = z.object({
    name: z.string().trim().min(1).max(60), distanceM: z.number().int().min(0).max(50000),
    blocked: z.boolean().optional(), blockReason: z.string().max(200).nullable().optional(), sortOrder: z.number().int().optional()
  });
  r.post('/places', h(async (req, res) => {
    const b = placeBody.parse(req.body);
    const p = await prisma.place.create({ data: b });
    await audit(prisma, req.user.id, 'place.create', 'place', p.id, b);
    res.status(201).json(p);
  }));
  r.patch('/places/:id', h(async (req, res) => {
    const pid = id.parse(req.params.id);
    const b = placeBody.partial().parse(req.body);
    if (b.blocked && !b.blockReason) throw bad('REASON_REQUIRED', 'Say why this place is blocked (e.g. school nearby).');
    const p = await prisma.place.update({ where: { id: pid }, data: b });
    await audit(prisma, req.user.id, 'place.update', 'place', pid, b);
    res.json(p);
  }));

  // ---------- Store settings, hours, licence, sales mode ----------
  const settingsView = (s) => { const { accessCodeHash, ...rest } = s; return { ...rest, licence: licenceState(s) }; };

  r.get('/settings', h(async (_req, res) => {
    const store = await loadStore(prisma);
    res.json({ settings: settingsView(store.settings), hours: store.hours });
  }));

  r.patch('/settings', h(async (req, res) => {
    const b = z.object({
      storeName: z.string().trim().min(2).max(60), tillNumber: z.string().regex(/^\d{5,8}$/, 'Till numbers are 5 to 8 digits.'),
      whatsappNumber: z.string().regex(/^254[17]\d{8}$/, 'Use 2547XXXXXXXX.'),
      licenceNo: z.string().trim().min(3).max(60).nullable(), licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      salesMode: z.enum(['DELIVERY', 'SHOWCASE']), pickupEnabled: z.boolean(),
      deliveryBaseKes: kes, deliveryPerKmKes: kes, deliveryStepM: z.number().int().min(100).max(5000),
      serviceFeeKes: kes, minAge: z.number().int().min(18).max(25) // law sets 18; never lower
    }).partial().parse(req.body);
    const data = { ...b };
    if (b.licenceExpiry !== undefined) data.licenceExpiry = b.licenceExpiry ? new Date(b.licenceExpiry + 'T00:00:00Z') : null;
    const s = await prisma.storeSettings.update({ where: { id: 1 }, data });
    await audit(prisma, req.user.id, 'settings.update', 'storeSettings', 1, b);
    res.json(settingsView(s));
  }));

  r.put('/hours', h(async (req, res) => {
    const rows = z.array(z.object({ weekday: z.number().int().min(0).max(6), opensAt: hhmm, closesAt: hhmm, closed: z.boolean() })).length(7).parse(req.body);
    if (new Set(rows.map((x) => x.weekday)).size !== 7) throw bad('HOURS_DAYS', 'Send each weekday once (0 = Sunday).');
    if (rows.some((x) => !x.closed && x.opensAt === x.closesAt)) throw bad('HOURS_EMPTY', 'Opening and closing time are the same. Mark the day closed instead.');
    await prisma.$transaction(async (tx) => {
      for (const x of rows) await tx.storeHours.upsert({ where: { weekday: x.weekday }, create: x, update: x });
      await audit(tx, req.user.id, 'hours.update', 'storeHours', null, rows);
    });
    res.json(await prisma.storeHours.findMany({ orderBy: { weekday: 'asc' } }));
  }));

  r.post('/access-code', h(async (req, res) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    await prisma.storeSettings.update({ where: { id: 1 }, data: { accessCodeHash: await bcrypt.hash(code, 10) } });
    await audit(prisma, req.user.id, 'accessCode.rotate', 'storeSettings', 1, null); // never log the code
    res.json({ ok: true });
  }));

  // ---------- Users (roles: ADMIN or CUSTOMER only) ----------
  r.get('/users', h(async (req, res) => {
    const q = z.object({ phone: z.string().optional() }).parse(req.query);
    const users = await prisma.user.findMany({ where: q.phone ? { phone: { contains: q.phone.replace(/\D/g, '') } } : {}, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json(users.map(meView));
  }));

  r.post('/users/:id/role', h(async (req, res) => {
    const uid = uuid.parse(req.params.id);
    const { role } = z.object({ role: z.enum(['ADMIN', 'CUSTOMER']) }).parse(req.body);
    if (uid === req.user.id && role !== 'ADMIN') throw conflict('SELF_DEMOTE', "You can't remove your own admin role.");
    const u = await prisma.user.update({ where: { id: uid }, data: { role } });
    await audit(prisma, req.user.id, 'user.role', 'user', uid, { role });
    res.json(meView(u));
  }));

  // ---------- Audit log ----------
  r.get('/audit', h(async (req, res) => {
    const q = z.object({ entity: z.string().optional(), entityId: z.string().optional(), take: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    res.json(await prisma.auditLog.findMany({
      where: { entity: q.entity, entityId: q.entityId }, orderBy: { createdAt: 'desc' }, take: q.take,
      include: { actor: { select: { id: true, name: true } } }
    }));
  }));

  return r;
}
