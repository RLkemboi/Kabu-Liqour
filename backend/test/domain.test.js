import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFeeKes } from '../src/domain/fees.js';
import { normalisePhone } from '../src/domain/phone.js';
import { normaliseMpesaCode } from '../src/domain/mpesa.js';
import { ageOn, isOldEnough } from '../src/domain/age.js';
import { isOpenAt, nextOpening } from '../src/domain/hours.js';
import { customerStatus, canMove } from '../src/domain/status.js';
import { bundleAnchor } from '../src/domain/bundles.js';

const fee = { deliveryBaseKes: 20, deliveryPerKmKes: 25, deliveryStepM: 500 };
// Nairobi is UTC+3 all year.
const nbo = (iso) => new Date(iso + '+03:00');

test('delivery fee: KES 20 + KES 25/km in 500 m steps, at least one step', () => {
  assert.equal(deliveryFeeKes(0, fee), 33);      // 1 step = 0.5 km -> 12.5 -> 13, +20
  assert.equal(deliveryFeeKes(300, fee), 33);
  assert.equal(deliveryFeeKes(500, fee), 33);
  assert.equal(deliveryFeeKes(501, fee), 45);    // 1 km -> 25 + 20
  assert.equal(deliveryFeeKes(1200, fee), 58);   // 1.5 km -> 37.5 -> 38 + 20
  assert.equal(deliveryFeeKes(3600, fee), 120);  // 4 km -> 100 + 20
  assert.throws(() => deliveryFeeKes(-1, fee));
});

test('phone numbers normalise to +254 format (Kabu Eats rule)', () => {
  assert.equal(normalisePhone('0712 345 678'), '+254712345678');
  assert.equal(normalisePhone('+254 112 345 678'), '+254112345678');
  assert.equal(normalisePhone('254712345678'), '+254712345678');
  assert.equal(normalisePhone('712345678'), '+254712345678');
  assert.equal(normalisePhone('0812345678'), null);
  assert.equal(normalisePhone('12345'), null);
});

test('M-Pesa codes: 10 letters and digits, upper-cased', () => {
  assert.equal(normaliseMpesaCode('slk4h7xq2p'), 'SLK4H7XQ2P');
  assert.equal(normaliseMpesaCode(' SLK4 H7XQ2P '), 'SLK4H7XQ2P');
  assert.equal(normaliseMpesaCode('SLK4H7XQ2'), null);
  assert.equal(normaliseMpesaCode('ABCDEFGHIJ'), null);
  assert.equal(normaliseMpesaCode('1234567890'), null);
  assert.equal(normaliseMpesaCode('SLK4H7XQ2P!'), null);
});

test('age uses Nairobi date and birthdays', () => {
  assert.equal(ageOn('2008-12-17', nbo('2026-12-17T00:30')), 18);
  // 23:30 UTC on 16 Dec is already 17 Dec in Nairobi.
  assert.equal(ageOn('2008-12-17', new Date('2026-12-16T21:30:00Z')), 18);
  assert.equal(ageOn('2008-12-17', nbo('2026-12-16T23:59')), 17);
  assert.equal(isOldEnough('2008-12-18', 18, nbo('2026-12-17T12:00')), false);
  assert.equal(isOldEnough('nonsense', 18), false);
});

test('legal hours: 10:00 to midnight in Nairobi time', () => {
  const hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opensAt: '10:00', closesAt: '24:00', closed: false }));
  assert.equal(isOpenAt(hours, nbo('2026-12-17T09:59')), false);
  assert.equal(isOpenAt(hours, nbo('2026-12-17T10:00')), true);
  assert.equal(isOpenAt(hours, nbo('2026-12-17T23:59')), true);
  assert.equal(isOpenAt(hours, nbo('2026-12-18T00:00')), false);
  // 07:30 UTC is 10:30 Nairobi: open even though UTC clock says 07:30.
  assert.equal(isOpenAt(hours, new Date('2026-12-17T07:30:00Z')), true);
  assert.deepEqual(nextOpening(hours, nbo('2026-12-17T08:00')), { weekday: 4, opensAt: '10:00', inDays: 0 });
  assert.equal(nextOpening(hours, nbo('2026-12-17T23:00')).inDays, 1);
});

test('legal hours: shifts past midnight and closed days', () => {
  // Fri (5) 17:00 to 02:00, Sat closed, others closed.
  const hours = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, opensAt: '17:00', closesAt: '02:00', closed: d !== 5 }));
  assert.equal(isOpenAt(hours, nbo('2026-12-18T16:59')), false); // Fri
  assert.equal(isOpenAt(hours, nbo('2026-12-18T22:00')), true);
  assert.equal(isOpenAt(hours, nbo('2026-12-19T01:59')), true);  // Sat early = Fri shift
  assert.equal(isOpenAt(hours, nbo('2026-12-19T02:00')), false);
  assert.equal(isOpenAt(hours, nbo('2026-12-19T22:00')), false); // Sat closed
  assert.equal(nextOpening(hours.map((h) => ({ ...h, closed: true })), nbo('2026-12-19T22:00')), null);
});

test('customer never sees back-office steps', () => {
  assert.equal(customerStatus({ status: 'RIDER_ASSIGNED', fulfilment: 'DELIVERY' }), 'PREPARING');
  assert.equal(customerStatus({ status: 'PACKING', fulfilment: 'DELIVERY' }), 'PREPARING');
  assert.equal(customerStatus({ status: 'DELIVERED', fulfilment: 'PICKUP' }), 'COLLECTED');
  assert.equal(customerStatus({ status: 'REFUSED', fulfilment: 'DELIVERY' }), 'NOT_DELIVERED');
  assert.equal(canMove({ status: 'PACKING', fulfilment: 'DELIVERY' }, 'READY_FOR_PICKUP'), false);
  assert.equal(canMove({ status: 'PACKING', fulfilment: 'PICKUP' }, 'READY_FOR_PICKUP'), true);
  assert.equal(canMove({ status: 'NEW', fulfilment: 'DELIVERY' }, 'PACKING'), false);
  assert.equal(canMove({ status: 'DELIVERED', fulfilment: 'DELIVERY' }, 'CANCELLED'), false);
});

test('bundle anchor is computed from current single prices', () => {
  const b = { priceKes: 3600, items: [{ qty: 1, productSize: { sellPriceKes: 2900 } }, { qty: 1, productSize: { sellPriceKes: 1150 } }] };
  assert.deepEqual(bundleAnchor(b), { separateKes: 4050, saveKes: 450, savePct: 11 });
  assert.equal(bundleAnchor({ priceKes: 5000, items: [{ qty: 2, productSize: { sellPriceKes: 2000 } }] }).saveKes, 0);
});

import { hashAccessCode, verifyAccessCode, issueAdminProof, checkAdminProof } from '../src/lib/access-code.js';

test('access codes: scrypt hash verifies only the right 6-digit code', async () => {
  const hash = await hashAccessCode('246810');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyAccessCode('246810', hash), true);
  assert.equal(await verifyAccessCode('246811', hash), false);
  assert.equal(await verifyAccessCode('24681', hash), false);
  assert.equal(await verifyAccessCode('246810', 'garbage'), false);
});

test('admin proof: tied to user, session and 12 h expiry', () => {
  const key = Buffer.alloc(32, 7), now = new Date('2026-12-17T10:00:00Z');
  const proof = issueAdminProof({ key, userId: 'u1', sessionId: 's1', now });
  assert.equal(checkAdminProof({ key, proof, userId: 'u1', sessionId: 's1', now }), true);
  assert.equal(checkAdminProof({ key, proof, userId: 'u1', sessionId: 's2', now }), false);
  assert.equal(checkAdminProof({ key, proof, userId: 'u2', sessionId: 's1', now }), false);
  assert.equal(checkAdminProof({ key, proof, userId: 'u1', sessionId: 's1', now: new Date('2026-12-17T22:00:01Z') }), false);
});
