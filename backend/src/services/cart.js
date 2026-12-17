// Prices a cart on the server. The app only sends ids and quantities; every price comes from the database.
import { z } from 'zod';
import { deliveryFeeKes } from '../domain/fees.js';
import { SIZE_INFO, bundleInclude } from './catalog.js';
import { bad } from '../lib/errors.js';

const qty = z.number().int().min(1).max(20);
export const cartSchema = z.object({
  items: z.array(z.discriminatedUnion('type', [
    z.object({ type: z.literal('single'), productSizeId: z.number().int().positive(), qty }),
    z.object({ type: z.literal('bundle'), bundleId: z.number().int().positive(), qty })
  ])).min(1).max(30),
  fulfilment: z.enum(['DELIVERY', 'PICKUP']),
  placeId: z.number().int().positive().optional()
});

// Returns { lines, subtotalKes, deliveryFeeKes, serviceFeeKes, totalKes, place, problems[] }.
// problems are per-item messages (out of stock, unavailable); an order can only be placed when it is empty.
export async function priceCart(db, cart, settings) {
  const problems = [];
  const sizeIds = [...new Set(cart.items.filter((i) => i.type === 'single').map((i) => i.productSizeId))];
  const bundleIds = [...new Set(cart.items.filter((i) => i.type === 'bundle').map((i) => i.bundleId))];
  const [sizes, bundles] = await Promise.all([
    db.productSize.findMany({ where: { id: { in: sizeIds } }, include: { product: true } }),
    db.bundle.findMany({ where: { id: { in: bundleIds } }, include: bundleInclude })
  ]);
  const sizeBy = new Map(sizes.map((s) => [s.id, s]));
  const bundleBy = new Map(bundles.map((b) => [b.id, b]));

  // Merge duplicate lines, then count how many bottles of each size the whole cart needs.
  const merged = new Map();
  for (const it of cart.items) {
    const k = it.type === 'single' ? 's' + it.productSizeId : 'b' + it.bundleId;
    merged.set(k, { ...it, qty: (merged.get(k)?.qty || 0) + it.qty });
  }
  const need = new Map();
  const stockOf = new Map();
  const lines = [];
  for (const it of merged.values()) {
    if (it.type === 'single') {
      const s = sizeBy.get(it.productSizeId);
      if (!s || !s.active || !s.product.active) { problems.push({ code: 'UNAVAILABLE', ref: it, message: 'This item is no longer available.' }); continue; }
      need.set(s.id, (need.get(s.id) || 0) + it.qty);
      stockOf.set(s.id, { stock: s.stockQty, name: `${s.product.name} ${SIZE_INFO[s.size].label}` });
      lines.push({
        type: 'single', productSizeId: s.id, name: s.product.name, sizeLabel: SIZE_INFO[s.size].label, qty: it.qty,
        unitSellPriceKes: s.sellPriceKes, unitBuyPriceKes: s.buyPriceKes, lineTotalKes: s.sellPriceKes * it.qty
      });
    } else {
      const b = bundleBy.get(it.bundleId);
      const ok = b && b.active && b.items.length && b.items.every((x) => x.productSize.active && x.productSize.product.active);
      if (!ok) { problems.push({ code: 'UNAVAILABLE', ref: it, message: 'This bundle is no longer available.' }); continue; }
      for (const x of b.items) {
        need.set(x.productSizeId, (need.get(x.productSizeId) || 0) + x.qty * it.qty);
        stockOf.set(x.productSizeId, { stock: x.productSize.stockQty, name: `${x.productSize.product.name} ${SIZE_INFO[x.productSize.size].label}` });
      }
      lines.push({
        type: 'bundle', bundleId: b.id, name: b.name, sizeLabel: null, qty: it.qty,
        unitSellPriceKes: b.priceKes,
        unitBuyPriceKes: b.items.reduce((s, x) => s + x.productSize.buyPriceKes * x.qty, 0),
        lineTotalKes: b.priceKes * it.qty,
        components: b.items.map((x) => ({ productSizeId: x.productSizeId, qty: x.qty }))
      });
    }
  }
  for (const [id, n] of need) {
    const s = stockOf.get(id);
    if (s.stock < n) {
      problems.push({ code: 'OUT_OF_STOCK', productSizeId: id, available: Math.max(0, s.stock),
        message: s.stock > 0 ? `Only ${s.stock} left of ${s.name}.` : `${s.name} is out of stock.` });
    }
  }

  let place = null, fee = 0;
  if (cart.fulfilment === 'DELIVERY') {
    if (!cart.placeId) throw bad('PLACE_REQUIRED', 'Choose where we should deliver.');
    place = await db.place.findUnique({ where: { id: cart.placeId } });
    if (!place) throw bad('PLACE_UNKNOWN', 'Choose a place from the list.');
    if (place.blocked) problems.push({ code: 'PLACE_BLOCKED', message: "We can't deliver there. Choose another place or pick up." });
    fee = deliveryFeeKes(place.distanceM, settings);
  } else if (!settings.pickupEnabled) {
    problems.push({ code: 'PICKUP_OFF', message: 'Pickup is not available right now.' });
  }

  const subtotalKes = lines.reduce((s, l) => s + l.lineTotalKes, 0);
  const serviceFeeKes = settings.serviceFeeKes;
  return {
    lines, subtotalKes, deliveryFeeKes: fee, serviceFeeKes, totalKes: subtotalKes + fee + serviceFeeKes,
    place: place && { id: place.id, name: place.name, distanceM: place.distanceM }, problems
  };
}

// What the customer sees of a priced cart (no buy prices).
export const publicQuote = (q) => ({
  lines: q.lines.map(({ unitBuyPriceKes, components, ...l }) => l),
  subtotalKes: q.subtotalKes, deliveryFeeKes: q.deliveryFeeKes, serviceFeeKes: q.serviceFeeKes,
  totalKes: q.totalKes, place: q.place, problems: q.problems
});
