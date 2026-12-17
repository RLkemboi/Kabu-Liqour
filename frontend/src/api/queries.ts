import { useQuery } from '@tanstack/preact-query';
import { api } from './client';
import type { Catalog, StoreInfo, Place, Quote, CartLine, CustomerOrder } from './types';

export const useStore = () => useQuery({ queryKey: ['store'], queryFn: () => api<StoreInfo>('/store', { auth: false }), refetchInterval: 60_000 });
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: () => api<Catalog>('/catalog', { auth: false }), staleTime: 30_000 });
export const usePlaces = () => useQuery({ queryKey: ['places'], queryFn: () => api<Place[]>('/places', { auth: false }), staleTime: 300_000 });

export const useQuote = (items: CartLine[], fulfilment: 'DELIVERY' | 'PICKUP', placeId: number | null) => useQuery({
  queryKey: ['quote', items, fulfilment, placeId],
  enabled: items.length > 0,
  // Without a place yet, price as pickup so the cart still shows a subtotal; the fee appears once a place is chosen.
  queryFn: () => api<Quote>('/quote', { auth: false, body: fulfilment === 'DELIVERY' && placeId ? { items, fulfilment, placeId } : { items, fulfilment: 'PICKUP' } }),
  placeholderData: (prev) => prev
});

export const useMyOrders = (enabled: boolean) => useQuery({ queryKey: ['orders'], queryFn: () => api<CustomerOrder[]>('/orders'), enabled });
export const useOrder = (id: string) => useQuery({
  queryKey: ['order', id], queryFn: () => api<CustomerOrder>('/orders/' + id),
  staleTime: 0, // always fetch fresh when the page opens
  // Live status: check every 15 s until the order is finished.
  refetchInterval: (q) => (q.state.data && ['DELIVERED', 'COLLECTED', 'NOT_DELIVERED', 'CANCELLED'].includes(q.state.data.status) ? false : 15_000)
});
