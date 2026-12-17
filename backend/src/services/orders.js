import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { cartSchema, priceCart } from './cart.js';
import { loadStore, orderingBlocks } from '../lib/settings.js';
import { isOldEnough } from '../domain/age.js';
import { normaliseMpesaCode } from '../domain/mpesa.js';
import { normalisePhone } from '../domain/phone.js';
import { customerStatus, canMove } from '../domain/status.js';
import { audit } from '../lib/audit.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';

export const placeOrderSchema = cartSchema.extend({
  room: z.string().trim().max(40).optional(),
  floor: z.string().trim().max(20).optional(),
  dropOff: z.enum(['DOOR', 'GATE']).optional(),
  note: z.string().trim().max(200).optional(),
  mpesaCode: z.string(),
  agreedIdCheck: z.literal(true, { errorMap: () => ({ message: 'Confirm you will show ID at handover.' }) })
});

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => 'LK-' + Array.from({ length: 5 }, () => REF_CHARS[randomInt(REF_CHARS.length)]).join('');

// Order taking: every legal and money rule is checked here, on the server, at the moment of the sale.
export async function placeOrder(db, user, input, now = new Date()) {
  const body = placeOrderSchema.parse(input);
  const store = await loadStore(db);

  const blocks = orderingBlocks(store, now);
  if (blocks.length) throw conflict(blocks[0].code, blocks[0].message, { blocks });
  if (!isOldEnough(user.dateOfBirth, store.settings.minAge, now)) throw forbidden(`You must be ${store.settings.minAge} or older to order.`);
  if (!user.accessVerified) throw new AppError(403, 'ACCESS_CODE_REQUIRED', 'Enter the 6-digit access code first.');
  const mpesaCode = normaliseMpesaCode(body.mpesaCode);
  if (!mpesaCode) throw bad('MPESA_CODE_INVALID', 'Check the M-Pesa code: it has 10 letters and numbers, like SLK4H7XQ2P.');

  const quote = await priceCart(db, body, store.settings);
  if (quote.problems.length) throw conflict('CART_PROBLEM', quote.problems[0].message, { problems: quote.problems });

  const delivery = body.fulfilment === 'DELIVERY';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const order = await db.order.create({
        data: {
          ref: newRef(), userId: user.id, fulfilment: body.fulfilment,
          placeId: delivery ? quote.place.id : null, distanceM: delivery ? quote.place.distanceM : null,
          room: delivery ? body.room : null, floor: delivery ? body.floor : null,
          dropOff: delivery ? (body.dropOff || 'DOOR') : null, note: body.note || null,
          mpesaCode, subtotalKes: quote.subtotalKes, deliveryFeeKes: quote.deliveryFeeKes,
          serviceFeeKes: quote.serviceFeeKes, totalKes: quote.totalKes,
          items: {
            create: quote.lines.map((l) => ({
              productSizeId: l.productSizeId ?? null, bundleId: l.bundleId ?? null, name: l.name, sizeLabel: l.sizeLabel,
              qty: l.qty, unitSellPriceKes: l.unitSellPriceKes, unitBuyPriceKes: l.unitBuyPriceKes, components: l.components ?? undefined
            }))
          }
        },
        include: orderInclude
      });
      return order;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const target = String(e.meta?.target || '');
        if (target.includes('mpesa')) throw conflict('MPESA_CODE_USED', 'This M-Pesa code was already used for another order. Check the code.');
        continue; // ref collision: try a new ref
      }
      throw e;
    }
  }
  throw new Error('could not allocate an order reference');
}

export const orderInclude = { items: true, place: true, checks: { orderBy: { createdAt: 'asc' } } };

// Customer view: simple status only. No internal status, buy prices or staff notes.
// Rider name and phone appear only while the order is on the way.
export function customerOrderView(o) {
  const st = customerStatus(o);
  return {
    id: o.id, ref: o.ref, status: st, fulfilment: o.fulfilment,
    place: o.place ? { id: o.place.id, name: o.place.name } : null,
    room: o.room, floor: o.floor, dropOff: o.dropOff,
    items: o.items.map((i) => ({ name: i.name, sizeLabel: i.sizeLabel, qty: i.qty, unitPriceKes: i.unitSellPriceKes, isBundle: !!i.bundleId })),
    subtotalKes: o.subtotalKes, deliveryFeeKes: o.deliveryFeeKes, serviceFeeKes: o.serviceFeeKes, totalKes: o.totalKes,
    mpesaCode: o.mpesaCode,
    rider: st === 'ON_THE_WAY' && o.riderName ? { name: o.riderName, phone: o.riderPhone } : null,
    paymentProblem: st === 'PAYMENT_PROBLEM' ? "We couldn't match your M-Pesa payment. Chat with us on WhatsApp and we'll sort it out." : null,
    createdAt: o.createdAt
  };
}

// ---- Staff actions. Each runs in one transaction and writes the audit log. ----

async function lockOrder(tx, id) {
  // Row lock so two staff clicking at once can't both take stock.
  const rows = await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!rows.length) throw notFound('Order not found.');
  return tx.order.findUnique({ where: { id }, include: orderInclude });
}

// Bottles each order needs, summed per product size (bundles expanded from their frozen components).
function bottlesNeeded(order) {
  const need = new Map();
  for (const it of order.items) {
    if (it.productSizeId) need.set(it.productSizeId, (need.get(it.productSizeId) || 0) + it.qty);
    for (const c of it.components || []) need.set(c.productSizeId, (need.get(c.productSizeId) || 0) + c.qty * it.qty);
  }
  return need;
}

async function takeStock(tx, order) {
  for (const [id, n] of bottlesNeeded(order)) {
    const r = await tx.productSize.updateMany({ where: { id, stockQty: { gte: n } }, data: { stockQty: { decrement: n } } });
    if (r.count !== 1) {
      const s = await tx.productSize.findUnique({ where: { id }, include: { product: true } });
      throw conflict('OUT_OF_STOCK', `Not enough stock for ${s?.product.name ?? 'an item'} (${s?.size}). Update stock or contact the customer.`, { productSizeId: id, have: s?.stockQty, need: n });
    }
  }
}

async function returnStock(tx, order) {
  for (const [id, n] of bottlesNeeded(order)) await tx.productSize.update({ where: { id }, data: { stockQty: { increment: n } } });
}

const TX = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 };

export function matchPayment(db, actor, orderId) {
  return db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.status !== 'NEW' && o.status !== 'PAYMENT_REJECTED') throw conflict('BAD_STATE', `Payment can't be matched when the order is ${o.status}.`);
    await takeStock(tx, o); // stock goes down once, here
    await tx.order.update({ where: { id: o.id }, data: { status: 'PAID', paymentStatus: 'MATCHED', rejectReason: null, paidAt: new Date() } });
    await audit(tx, actor.id, 'payment.match', 'order', o.id, { mpesaCode: o.mpesaCode, totalKes: o.totalKes });
    return tx.order.findUnique({ where: { id: o.id }, include: orderInclude });
  }, TX);
}

export function rejectPayment(db, actor, orderId, reason) {
  return db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.status !== 'NEW') throw conflict('BAD_STATE', `Payment can't be rejected when the order is ${o.status}.`);
    await tx.order.update({ where: { id: o.id }, data: { status: 'PAYMENT_REJECTED', paymentStatus: 'REJECTED', rejectReason: reason } });
    await audit(tx, actor.id, 'payment.reject', 'order', o.id, { mpesaCode: o.mpesaCode, reason });
    return tx.order.findUnique({ where: { id: o.id }, include: orderInclude });
  }, TX);
}

export function assignRider(db, actor, orderId, { name, phone }) {
  const p = normalisePhone(phone);
  if (!p) throw bad('PHONE_INVALID', "Enter the rider's Kenyan phone number.");
  return db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (o.fulfilment !== 'DELIVERY') throw conflict('BAD_STATE', 'Pickup orders have no rider.');
    if (!['PACKING', 'RIDER_ASSIGNED'].includes(o.status)) throw conflict('BAD_STATE', 'Assign a rider while the order is being packed.');
    await tx.order.update({ where: { id: o.id }, data: { riderName: name, riderPhone: p, status: 'RIDER_ASSIGNED' } });
    await audit(tx, actor.id, 'order.rider', 'order', o.id, { riderName: name });
    return tx.order.findUnique({ where: { id: o.id }, include: orderInclude });
  }, TX);
}

export function moveOrder(db, actor, orderId, to) {
  return db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    if (!canMove(o, to)) throw conflict('BAD_STATE', `Can't move a ${o.fulfilment.toLowerCase()} order from ${o.status} to ${to}.`);
    if (to === 'ON_THE_WAY' && !o.riderName) throw conflict('RIDER_REQUIRED', 'Add the rider first.');
    const data = { status: to };
    if (to === 'ON_THE_WAY') data.dispatchedAt = new Date();
    if (to === 'CANCELLED') {
      data.completedAt = new Date();
      if (o.paymentStatus === 'MATCHED') await returnStock(tx, o); // refund is handled by staff via the till
    }
    await tx.order.update({ where: { id: o.id }, data });
    await audit(tx, actor.id, 'order.status', 'order', o.id, { from: o.status, to });
    return tx.order.findUnique({ where: { id: o.id }, include: orderInclude });
  }, TX);
}

// ID check at handover (door, gate or pickup counter). Every refusal is logged.
export function recordHandover(db, actor, orderId, { result, notes }) {
  return db.$transaction(async (tx) => {
    const o = await lockOrder(tx, orderId);
    const ready = o.fulfilment === 'DELIVERY' ? 'ON_THE_WAY' : 'READY_FOR_PICKUP';
    if (o.status !== ready) throw conflict('BAD_STATE', `Record the handover when the order is ${ready}.`);
    await tx.deliveryCheck.create({ data: { orderId: o.id, result, notes: notes || null, recordedBy: actor.id } });
    const passed = result === 'PASSED';
    if (!passed) await returnStock(tx, o); // bottles come back to the shelf; staff decide on the money
    await tx.order.update({ where: { id: o.id }, data: { status: passed ? 'DELIVERED' : 'REFUSED', completedAt: new Date() } });
    await audit(tx, actor.id, passed ? 'handover.passed' : 'handover.refused', 'order', o.id, { result, notes: notes || null });
    return tx.order.findUnique({ where: { id: o.id }, include: orderInclude });
  }, TX);
}
