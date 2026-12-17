// Cart kept on this device. It holds only ids and quantities: prices always come from the server.
import { signal, computed, effect } from '@preact/signals';
import type { CartLine } from '../api/types';

const KEY = 'lk.cart.v1';
const load = (): CartLine[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
export const cart = signal<CartLine[]>(load());
effect(() => { try { localStorage.setItem(KEY, JSON.stringify(cart.value)); } catch { /* ignore */ } });

export const cartCount = computed(() => cart.value.reduce((s, l) => s + l.qty, 0));
const same = (a: CartLine, b: CartLine) => a.type === b.type && (a.type === 'single' ? a.productSizeId === (b as any).productSizeId : a.bundleId === (b as any).bundleId);

export function addToCart(line: CartLine) {
  const i = cart.value.findIndex((l) => same(l, line));
  if (i < 0) cart.value = [...cart.value, line];
  else cart.value = cart.value.map((l, j) => (j === i ? { ...l, qty: Math.min(20, l.qty + line.qty) } : l));
}
export function setQty(line: CartLine, qty: number) {
  cart.value = qty <= 0 ? cart.value.filter((l) => !same(l, line)) : cart.value.map((l) => (same(l, line) ? { ...l, qty: Math.min(20, qty) } : l));
}
export const clearCart = () => { cart.value = []; };

// Checkout choices, remembered while the customer moves between screens.
export const checkoutChoice = signal<{ fulfilment: 'DELIVERY' | 'PICKUP'; placeId: number | null }>({ fulfilment: 'DELIVERY', placeId: null });
