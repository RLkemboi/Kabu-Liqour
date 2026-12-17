import { useState } from 'preact/hooks';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { api } from '../api/client';
import type { AdminOrder, OrderStatus } from '../api/types';
import { kes, km } from '../lib/format';
import { AdminSpinner, useAction } from './Admin';

const FILTERS: [string, string][] = [
  ['NEW,PAYMENT_REJECTED', 'Check payment'], ['PAID,PACKING,RIDER_ASSIGNED,READY_FOR_PICKUP', 'To pack & send'],
  ['ON_THE_WAY', 'On the way'], ['DELIVERED,REFUSED,CANCELLED', 'Finished'], ['', 'All']
];
const LABEL: Record<OrderStatus, string> = {
  NEW: 'New · check payment', PAYMENT_REJECTED: 'Payment rejected', PAID: 'Paid', PACKING: 'Packing', RIDER_ASSIGNED: 'Rider assigned',
  READY_FOR_PICKUP: 'Ready for pickup', ON_THE_WAY: 'On the way', DELIVERED: 'Delivered', REFUSED: 'Refused at handover', CANCELLED: 'Cancelled'
};
const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-KE'); };

export function OrdersPage() {
  const [filter, setFilter] = useState(FILTERS[0][0]);
  const orders = useQuery({ queryKey: ['admin', 'orders', filter], queryFn: () => api<AdminOrder[]>('/admin/orders' + (filter ? `?status=${filter}` : '')), refetchInterval: 20_000 });
  return (
    <>
      <div class="chips">{FILTERS.map(([k, l]) => <button key={l} class={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{l}</button>)}</div>
      {orders.isLoading && <AdminSpinner />}
      {orders.data && !orders.data.length && <p class="muted">No orders here.</p>}
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Order</th><th>Customer</th><th>Where</th><th>M-Pesa code</th><th>Total</th><th>Status</th></tr></thead>
          <tbody>
            {orders.data?.map((o) => (
              <tr key={o.id} onClick={() => { location.hash = '/admin/orders/' + o.id; }} class="clickable">
                <td><a href={`#/admin/orders/${o.id}`}>{o.ref}</a><div class="muted small">{ago(o.createdAt)}</div></td>
                <td>{o.user.name}<div class="muted small">{o.user.phone}</div></td>
                <td>{o.fulfilment === 'PICKUP' ? 'Pickup' : o.place?.name}</td>
                <td class="mono">{o.mpesaCode}</td>
                <td>{kes(o.totalKes)}</td>
                <td><span class={'status-chip a-' + o.status.toLowerCase()}>{LABEL[o.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function OrderDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'order', id], queryFn: () => api<AdminOrder>('/admin/orders/' + id) });
  const act = useAction();
  const [reason, setReason] = useState('');
  const [rider, setRider] = useState({ name: '', phone: '' });
  const [refuse, setRefuse] = useState({ result: '', notes: '' });
  const o = q.data;
  if (q.isLoading) return <AdminSpinner />;
  if (!o) return <p>Order not found. <a href="#/admin">Back</a></p>;

  const call = (path: string, body: unknown) => act.run(async () => {
    const r = await api<AdminOrder>(`/admin/orders/${o.id}/${path}`, { body });
    // Action replies don't carry the customer block, so keep the one we have and refetch the full order.
    qc.setQueryData<AdminOrder>(['admin', 'order', id], (old) => ({ ...r, user: r.user ?? old?.user ?? o.user }));
    qc.invalidateQueries({ queryKey: ['admin', 'order', id] });
    qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
    qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
  });
  const margin = o.items.reduce((s, i) => s + (i.unitSellPriceKes - i.unitBuyPriceKes) * i.qty, 0);
  const age = o.user.dateOfBirth ? Math.floor((Date.now() - new Date(o.user.dateOfBirth).getTime()) / 31557600000) : null;
  const handoverReady = o.status === 'ON_THE_WAY' || o.status === 'READY_FOR_PICKUP';

  return (
    <div class="detail">
      <a href="#/admin/orders" class="small">← All orders</a>
      <div class="row between wrap">
        <h1>{o.ref} <span class={'status-chip a-' + o.status.toLowerCase()}>{LABEL[o.status]}</span></h1>
        <div class="muted small">Customer sees: <b>{o.customerStatus.replace(/_/g, ' ').toLowerCase()}</b></div>
      </div>

      <div class="detail-grid">
        <section class="card">
          <h2 class="card-title">Payment</h2>
          <div class="pay-box"><div><div class="muted small">M-Pesa code</div><div class="mono big">{o.mpesaCode}</div></div><div><div class="muted small">Amount to find on the till</div><div class="big">{kes(o.totalKes)}</div></div></div>
          <div class="muted small">Customer phone {o.user.phone}. Check the till statement for this code and amount.</div>
          {o.rejectReason && <div class="alert">Rejected: {o.rejectReason}</div>}
          {(o.status === 'NEW' || o.status === 'PAYMENT_REJECTED') && (
            <div class="actions">
              <button class="btn maroon" disabled={act.busy} onClick={() => call('payment', { action: 'match' })}>Payment matched · take stock</button>
              {o.status === 'NEW' && (
                <div class="row gap8 wrap">
                  <input placeholder="Reason, e.g. no such code on the till" value={reason} onInput={(e) => setReason(e.currentTarget.value)} class="grow" />
                  <button class="btn ghost" disabled={act.busy || reason.trim().length < 3} onClick={() => call('payment', { action: 'reject', reason: reason.trim() })}>Reject payment</button>
                </div>
              )}
            </div>
          )}
        </section>

        <section class="card">
          <h2 class="card-title">{o.fulfilment === 'PICKUP' ? 'Pickup at the counter' : 'Delivery'}</h2>
          {o.fulfilment === 'DELIVERY' && <>
            <div class="strong">{o.place?.name} <span class="muted small">{o.distanceM != null && km(o.distanceM)}</span></div>
            <div class="small">{[o.room && `Room ${o.room}`, o.floor && `Floor ${o.floor}`, o.dropOff === 'GATE' ? 'Gate drop-off' : 'Door drop-off'].filter(Boolean).join(' · ')}</div>
          </>}
          {o.note && <div class="note-card small">Note: {o.note}</div>}
          <div class="small">{o.user.name}{age != null && ` · ${age} yrs by date of birth`}</div>
          {o.riderName && <div class="small">Rider: <b>{o.riderName}</b> {o.riderPhone}</div>}

          <div class="actions">
            {o.status === 'PAID' && <button class="btn" disabled={act.busy} onClick={() => call('status', { to: 'PACKING' })}>Start packing</button>}
            {o.fulfilment === 'DELIVERY' && (o.status === 'PACKING' || o.status === 'RIDER_ASSIGNED') && (
              <div class="row gap8 wrap">
                <input placeholder="Rider name" value={rider.name || o.riderName || ''} onInput={(e) => setRider({ ...rider, name: e.currentTarget.value })} />
                <input placeholder="Rider phone" type="tel" value={rider.phone || o.riderPhone || ''} onInput={(e) => setRider({ ...rider, phone: e.currentTarget.value })} />
                <button class="btn ghost" disabled={act.busy} onClick={() => call('rider', { name: (rider.name || o.riderName || '').trim(), phone: rider.phone || o.riderPhone || '' })}>Save rider</button>
              </div>
            )}
            {o.status === 'RIDER_ASSIGNED' && <button class="btn" disabled={act.busy} onClick={() => call('status', { to: 'ON_THE_WAY' })}>Rider left · on the way</button>}
            {o.status === 'PACKING' && o.fulfilment === 'PICKUP' && <button class="btn" disabled={act.busy} onClick={() => call('status', { to: 'READY_FOR_PICKUP' })}>Ready for pickup</button>}
            {handoverReady && (
              <div class="handover">
                <div class="label">ID CHECK AT HANDOVER</div>
                <button class="btn green" disabled={act.busy} onClick={() => call('handover', { result: 'PASSED' })}>ID checked · handed over</button>
                <div class="row gap8 wrap">
                  <select value={refuse.result} onChange={(e) => setRefuse({ ...refuse, result: e.currentTarget.value })}>
                    <option value="">Refused because…</option><option value="NO_ID">No ID</option><option value="UNDER_AGE">Under 18</option><option value="INTOXICATED">Clearly drunk</option><option value="NO_ONE_HOME">No one there</option>
                  </select>
                  <input placeholder="Notes (optional)" value={refuse.notes} onInput={(e) => setRefuse({ ...refuse, notes: e.currentTarget.value })} class="grow" />
                  <button class="btn ghost" disabled={act.busy || !refuse.result} onClick={() => call('handover', { result: refuse.result, notes: refuse.notes || undefined })}>Log refusal</button>
                </div>
                <div class="muted small">A refusal puts the bottles back in stock. Decide on the money with the customer (refunds go through the till).</div>
              </div>
            )}
            {['NEW', 'PAYMENT_REJECTED', 'PAID', 'PACKING', 'RIDER_ASSIGNED'].includes(o.status) && (
              <button class="link danger" disabled={act.busy} onClick={() => confirmCancel() && call('status', { to: 'CANCELLED' })}>Cancel order</button>
            )}
          </div>
        </section>

        <section class="card span2">
          <h2 class="card-title">Items</h2>
          <table class="table compact">
            <thead><tr><th>Item</th><th>Qty</th><th>Sell</th><th>Buy</th><th>Line</th></tr></thead>
            <tbody>{o.items.map((i) => <tr key={i.id}><td>{i.name}{i.sizeLabel ? ` · ${i.sizeLabel}` : ''}{i.bundleId ? ' (bundle)' : ''}</td><td>{i.qty}</td><td>{kes(i.unitSellPriceKes)}</td><td class="muted">{kes(i.unitBuyPriceKes)}</td><td>{kes(i.unitSellPriceKes * i.qty)}</td></tr>)}</tbody>
          </table>
          <div class="row between small"><span>Delivery {kes(o.deliveryFeeKes)} · Service {kes(o.serviceFeeKes)}</span><span>Total <b>{kes(o.totalKes)}</b> · Margin {kes(margin)}</span></div>
          {o.checks.length > 0 && <div class="small">ID checks: {o.checks.map((c) => `${c.result.replace('_', ' ').toLowerCase()}${c.notes ? ` (${c.notes})` : ''}`).join(', ')}</div>}
        </section>
      </div>
      {act.error && <div class="alert sticky">{act.error}</div>}
    </div>
  );
}

// A plain confirm keeps an accidental tap from cancelling an order.
const confirmCancel = () => window.confirm('Cancel this order? If it was paid, the bottles go back in stock and you refund the customer through the till.');
