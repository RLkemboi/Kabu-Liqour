import { Router } from 'express';
import { h, notFound } from '../lib/errors.js';
import { placeOrder, customerOrderView, orderInclude } from '../services/orders.js';

export function orderRoutes({ prisma }) {
  const r = Router();

  r.post('/', h(async (req, res) => {
    const order = await placeOrder(prisma, req.user, req.body);
    res.status(201).json(customerOrderView(order));
  }));

  r.get('/', h(async (req, res) => {
    const orders = await prisma.order.findMany({ where: { userId: req.user.id }, include: orderInclude, orderBy: { createdAt: 'desc' }, take: 50 });
    res.json(orders.map(customerOrderView));
  }));

  r.get('/:id', h(async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw notFound('Order not found.');
    const o = await prisma.order.findFirst({ where: { id: req.params.id, userId: req.user.id }, include: orderInclude });
    if (!o) throw notFound('Order not found.'); // also hides other customers' orders
    res.json(customerOrderView(o));
  }));

  return r;
}
