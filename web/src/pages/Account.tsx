import { useMyOrders } from '../api/queries';
import { isAdmin, me, signOut } from '../api/auth';
import { TopBar, Spinner, Notice } from '../components/Bits';
import { kes } from '../lib/format';
import { go } from '../lib/router';

const LABEL: Record<string, string> = {
  PLACED: 'Placed', PAYMENT_PROBLEM: 'Payment problem', PAYMENT_CONFIRMED: 'Payment confirmed', PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Ready for pickup', ON_THE_WAY: 'On the way', DELIVERED: 'Delivered', COLLECTED: 'Collected', NOT_DELIVERED: 'Not delivered', CANCELLED: 'Cancelled'
};

export function AccountPage() {
  const u = me.value;
  const orders = useMyOrders(!!u);
  if (!u) return (
    <div class="page">
      <TopBar title="Account" />
      <div class="empty-light"><h2 class="serif">Sign in to see your orders</h2><a class="cta lk-cta" href="#/signin?next=/account">Sign in or create account</a></div>
      <Notice />
    </div>
  );
  return (
    <div class="page">
      <TopBar title="Account" />
      <section class="card">
        <div class="strong">{u.name}</div>
        <div class="muted small">{u.phone}</div>
        <div class="row gap8 wrap">
          {isAdmin.value && <a class="pill solid" href="#/admin">Open admin</a>}
          <button class="pill" onClick={async () => { await signOut(); go('/'); }}>Sign out</button>
        </div>
      </section>
      <h2 class="section-title">My orders</h2>
      {orders.isLoading && <Spinner />}
      {orders.data && !orders.data.length && <p class="muted">No orders yet.</p>}
      <ul class="order-list">
        {orders.data?.map((o) => (
          <li key={o.id}><a href={`#/order/${o.id}`} class="order-row">
            <div class="grow"><div class="strong">{o.ref}</div><div class="muted small">{new Date(o.createdAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })} · {o.items.length} item(s)</div></div>
            <div class="right"><div class={'status-chip s-' + o.status.toLowerCase()}>{LABEL[o.status]}</div><div class="small">{kes(o.totalKes)}</div></div>
          </a></li>
        ))}
      </ul>
      <Notice />
    </div>
  );
}
