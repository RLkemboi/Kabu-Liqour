// Order status (customer view). Refreshes every 15 s. Rider name and phone appear once the order is on the way.
import { useOrder, useStore } from '../api/queries';
import type { CustomerStatus } from '../api/types';
import { TopBar, Spinner, ErrorBox, Notice, waLink } from '../components/Bits';
import { IconChat, IconPhone } from '../components/Icons';
import { kes } from '../lib/format';

const DELIVERY: { key: CustomerStatus[]; label: string; hint: string }[] = [
  { key: ['PLACED'], label: 'Placed', hint: 'Checking your payment, usually under 10 minutes' },
  { key: ['PAYMENT_CONFIRMED'], label: 'Payment confirmed', hint: 'Payment received, packing next' },
  { key: ['PREPARING'], label: 'Preparing', hint: 'Your rider leaves in a few minutes' },
  { key: ['ON_THE_WAY'], label: 'On the way', hint: 'Have your ID ready at the door' },
  { key: ['DELIVERED'], label: 'Delivered', hint: 'Thank you for ordering. Drink responsibly.' }
];
const PICKUP = [
  DELIVERY[0], DELIVERY[1],
  { key: ['PREPARING'] as CustomerStatus[], label: 'Preparing', hint: 'Packing your order' },
  { key: ['READY_FOR_PICKUP'] as CustomerStatus[], label: 'Ready for pickup', hint: 'Come to the counter with your ID' },
  { key: ['COLLECTED'] as CustomerStatus[], label: 'Collected', hint: 'Thank you for ordering. Drink responsibly.' }
];

export function StatusPage({ id }: { id: string }) {
  const order = useOrder(id);
  const store = useStore();
  const o = order.data;
  if (order.isLoading) return <div class="page center-fill"><Spinner /></div>;
  if (order.error || !o) return <div class="page"><TopBar title="Your order" fallback="/account" /><ErrorBox error={order.error} retry={() => order.refetch()} /></div>;

  const steps = o.fulfilment === 'PICKUP' ? PICKUP : DELIVERY;
  const at = steps.findIndex((s) => s.key.includes(o.status));
  const exception = ['PAYMENT_PROBLEM', 'NOT_DELIVERED', 'CANCELLED'].includes(o.status);
  const wa = store.data ? waLink(store.data.whatsappNumber, `Hi LIQA KABU, about order ${o.ref}`) : null;
  const progress = at < 0 ? 0 : at / (steps.length - 1);

  return (
    <div class="page status">
      <TopBar title={`Order ${o.ref}`} fallback="/account" />
      <section class="status-hero">
        <div class="kicker dark">{o.fulfilment === 'PICKUP' ? 'PICKUP' : `TO ${o.place?.name?.toUpperCase() || ''}`}</div>
        <h1 class="serif lk-swap" key={o.status}>{exception ? exceptionTitle(o.status) : steps[at]?.label}</h1>
        <p class="muted">{exception ? o.paymentProblem || exceptionHint(o.status) : steps[at]?.hint}</p>
        {o.fulfilment === 'DELIVERY' && !exception && (
          <div class="route" aria-hidden="true">
            <div class="route-line"><div class="route-fill" style={{ width: `${progress * 100}%` }} /></div>
            <span class="pin store">Store</span><span class="pin dest">{o.place?.name}</span>
            <span class={'rider-dot' + (o.status === 'ON_THE_WAY' ? ' moving' : '')} style={{ left: `${o.status === 'ON_THE_WAY' ? 60 : o.status === 'DELIVERED' ? 100 : 0}%` }} />
          </div>
        )}
      </section>

      {!exception && (
        <ol class="steps" aria-label="Order progress">
          {steps.map((s, i) => (
            <li key={s.label} class={i < at || (i === at && i === steps.length - 1) ? 'done' : i === at ? 'now' : ''}>
              <span class="step-dot" /><span>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      {o.rider && (
        <section class="card rider lk-in">
          <div class="grow"><div class="muted small">Your rider</div><div class="strong">{o.rider.name}</div></div>
          <a class="round solid" href={`tel:${o.rider.phone}`} aria-label={`Call ${o.rider.name}`}><IconPhone /></a>
        </section>
      )}

      <section class="card">
        <h2 class="card-title">Order details</h2>
        {o.items.map((i, k) => <div key={k} class="row between small"><span>{i.qty} × {i.name}{i.sizeLabel ? ` · ${i.sizeLabel}` : ''}</span><span>{kes(i.unitPriceKes * i.qty)}</span></div>)}
        <hr />
        <div class="row between small"><span>Delivery</span><span>{kes(o.deliveryFeeKes)}</span></div>
        <div class="row between total"><span>Total paid</span><span>{kes(o.totalKes)}</span></div>
        <div class="muted small">M-Pesa code {o.mpesaCode}</div>
        {o.fulfilment === 'DELIVERY' && <div class="muted small">{[o.room && `Room ${o.room}`, o.floor && `Floor ${o.floor}`, o.dropOff === 'GATE' ? 'At the gate' : 'At the door'].filter(Boolean).join(' · ')} · ID checked at handover</div>}
      </section>

      {wa && <a class="block-btn ghost" href={wa} target="_blank" rel="noopener"><IconChat /> Chat with us on WhatsApp</a>}
      <Notice />
    </div>
  );
}

const exceptionTitle = (s: CustomerStatus) => (s === 'PAYMENT_PROBLEM' ? 'Payment problem' : s === 'NOT_DELIVERED' ? 'Not delivered' : 'Cancelled');
const exceptionHint = (s: CustomerStatus) => (s === 'NOT_DELIVERED'
  ? "We couldn't hand over your order (ID check at the door). Chat with us on WhatsApp about next steps."
  : 'This order was cancelled. Chat with us on WhatsApp if you have questions.');
