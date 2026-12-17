import { Router } from 'express';
import { h } from '../lib/errors.js';
import { loadStore, orderingBlocks, licenceState } from '../lib/settings.js';
import { getCatalog } from '../services/catalog.js';
import { cartSchema, priceCart, publicQuote } from '../services/cart.js';
import { deliveryFeeKes } from '../domain/fees.js';

export function publicRoutes({ prisma }) {
  const r = Router();

  r.get('/health', h(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  }));

  // What the app needs before showing checkout: open now? till number? WhatsApp?
  r.get('/store', h(async (_req, res) => {
    const store = await loadStore(prisma);
    const s = store.settings;
    const blocks = orderingBlocks(store);
    res.json({
      storeName: s.storeName, salesMode: s.salesMode, tillNumber: s.tillNumber, whatsappNumber: s.whatsappNumber,
      pickupEnabled: s.pickupEnabled, minAge: s.minAge, serviceFeeKes: s.serviceFeeKes,
      deliveryFee: { baseKes: s.deliveryBaseKes, perKmKes: s.deliveryPerKmKes, stepM: s.deliveryStepM },
      canOrder: blocks.length === 0, blocks: blocks.map(({ code, message, nextOpening }) => ({ code, message, nextOpening })),
      licensed: licenceState(s).valid,
      hours: store.hours.map(({ weekday, opensAt, closesAt, closed }) => ({ weekday, opensAt, closesAt, closed })),
      notice: 'Drink responsibly. Not for sale to persons under the age of 18.'
    });
  }));

  r.get('/catalog', h(async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=30');
    res.json(await getCatalog(prisma));
  }));

  r.get('/places', h(async (_req, res) => {
    const { settings } = await loadStore(prisma);
    const places = await prisma.place.findMany({ where: { blocked: false }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
    res.json(places.map((p) => ({ id: p.id, name: p.name, distanceM: p.distanceM, deliveryFeeKes: deliveryFeeKes(p.distanceM, settings) })));
  }));

  // Server-priced cart for the cart and checkout screens. Same maths as placing the order.
  r.post('/quote', h(async (req, res) => {
    const cart = cartSchema.parse(req.body);
    const store = await loadStore(prisma);
    const q = await priceCart(prisma, cart, store.settings);
    const blocks = orderingBlocks(store);
    res.json({ ...publicQuote(q), canOrder: blocks.length === 0 && q.problems.length === 0, blocks });
  }));

  return r;
}
