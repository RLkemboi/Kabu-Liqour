// Checkout: delivery or pickup, place, then pay the till by hand and type the M-Pesa code.
// The server re-prices everything and checks hours, licence, age, stock and the code when the order is placed.
import { useState } from 'preact/hooks';
import { useQueryClient } from '@tanstack/preact-query';
import { api, ApiError } from '../api/client';
import { usePlaces, useQuote, useStore } from '../api/queries';
import type { CustomerOrder } from '../api/types';
import { canOrderAccount } from '../api/auth';
import { TopBar, Spinner, ErrorBox, Notice, waLink } from '../components/Bits';
import { IconCheck, IconCopy } from '../components/Icons';
import { cart, checkoutChoice, clearCart } from '../state/cart';
import { kes, km } from '../lib/format';
import { go } from '../lib/router';

export function CheckoutPage() {
  if (!canOrderAccount.value) { redirect('/signin?next=/checkout'); return null; }
  if (!cart.value.length) { redirect('/cart'); return null; }
  return <Checkout />;
}

// Only redirect if we're still on Checkout. After an order is placed the cart empties while we move to the
// status page; without this check the empty-cart rule would send the customer back to the cart.
const redirect = (to: string) => setTimeout(() => { if (location.hash.replace(/^#/, '').startsWith('/checkout')) go(to); }, 0);

function Checkout() {
  const store = useStore();
  const places = usePlaces();
  const qc = useQueryClient();
  const choice = checkoutChoice.value;
  const setChoice = (p: Partial<typeof choice>) => { checkoutChoice.value = { ...choice, ...p }; };
  const quote = useQuote(cart.value, choice.fulfilment, choice.placeId);
  const [search, setSearch] = useState('');
  const [f, setF] = useState({ room: '', floor: '', dropOff: 'DOOR' as 'DOOR' | 'GATE', note: '', code: '', agreed: false });
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const delivery = choice.fulfilment === 'DELIVERY';
  const place = places.data?.find((p) => p.id === choice.placeId) || null;
  const q = quote.data;
  const s = store.data;
  const code = f.code.replace(/\s/g, '').toUpperCase();
  const codeOk = /^[A-Z0-9]{10}$/.test(code) && /[A-Z]/.test(code) && /\d/.test(code);
  const priced = q && (!delivery || q.place);
  const ready = priced && q!.canOrder && codeOk && f.agreed && (!delivery || !!place) && !busy;

  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1500); } catch { /* clipboard blocked: the number is on screen */ }
  };

  const place_order = async () => {
    if (!ready) return;
    setBusy(true); setError('');
    try {
      const order = await api<CustomerOrder>('/orders', { body: {
        items: cart.value, fulfilment: choice.fulfilment, ...(delivery ? { placeId: choice.placeId, room: f.room || undefined, floor: f.floor || undefined, dropOff: f.dropOff } : {}),
        note: f.note || undefined, mpesaCode: code, agreedIdCheck: true
      } });
      go('/order/' + order.id); // move first, then empty the cart
      clearCart();
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['catalog'] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      qc.invalidateQueries({ queryKey: ['quote'] });
    } finally { setBusy(false); }
  };

  const matches = (places.data || []).filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div class="page">
      <TopBar title="Checkout" fallback="/cart" />
      {(store.isLoading || quote.isLoading) && <Spinner />}
      {quote.error && <ErrorBox error={quote.error} retry={() => quote.refetch()} />}

      {s && !s.canOrder && <div class="alert big">{s.blocks[0]?.message} <a href={waLink(s.whatsappNumber, 'Hi LIQA KABU')} target="_blank" rel="noopener">Chat on WhatsApp</a></div>}

      <section class="card">
        <div class="seg" role="group" aria-label="Delivery or pickup">
          <span class="seg-thumb" style={{ transform: delivery ? 'none' : 'translateX(100%)' }} />
          <button class={delivery ? 'on' : ''} aria-pressed={delivery} onClick={() => setChoice({ fulfilment: 'DELIVERY' })}>Delivery</button>
          <button class={!delivery ? 'on' : ''} aria-pressed={!delivery} disabled={s ? !s.pickupEnabled : false} onClick={() => setChoice({ fulfilment: 'PICKUP' })}>Pickup</button>
        </div>
        {delivery ? (
          place ? (
            <div class="picked lk-in">
              <div class="grow"><div class="strong">{place.name}</div><div class="muted small">{km(place.distanceM)} from the store · {kes(place.deliveryFeeKes)}</div></div>
              <button class="link" onClick={() => setChoice({ placeId: null })}>Change</button>
            </div>
          ) : (
            <div class="place-pick">
              <label>Where should we deliver?<input type="search" placeholder="Search your apartment or building" value={search} onInput={(e) => setSearch(e.currentTarget.value)} /></label>
              {places.isLoading && <Spinner />}
              <div class="place-list" role="listbox" aria-label="Places">
                {matches.map((p) => (
                  <button key={p.id} role="option" class="place-row" onClick={() => { setChoice({ placeId: p.id }); setSearch(''); }}>
                    <span>{p.name}</span><span class="muted small">{km(p.distanceM)} · {kes(p.deliveryFeeKes)}</span>
                  </button>
                ))}
                {places.data && !matches.length && <p class="muted small">No place by that name. We deliver to the listed places only.</p>}
              </div>
            </div>
          )
        ) : (
          <p class="muted">Collect from the LIQA KABU counter. Bring your ID: we check it before handing over.</p>
        )}
        {delivery && place && (
          <div class="grid2 lk-in">
            <label>Room / house no.<input value={f.room} maxLength={40} onInput={(e) => setF({ ...f, room: e.currentTarget.value })} /></label>
            <label>Floor<input value={f.floor} maxLength={20} onInput={(e) => setF({ ...f, floor: e.currentTarget.value })} /></label>
            <div class="span2">
              <div class="label">Drop-off</div>
              <div class="chips">
                {(['DOOR', 'GATE'] as const).map((d) => <button key={d} class={'chip' + (f.dropOff === d ? ' on' : '')} aria-pressed={f.dropOff === d} onClick={() => setF({ ...f, dropOff: d })}>{d === 'DOOR' ? 'At my door' : 'At the gate'}</button>)}
              </div>
            </div>
            <label class="span2">Note for the rider (optional)<input value={f.note} maxLength={200} onInput={(e) => setF({ ...f, note: e.currentTarget.value })} /></label>
          </div>
        )}
      </section>

      {q && (
        <section class="card">
          <h2 class="card-title">Your order</h2>
          {q.lines.map((l, i) => <div key={i} class="row between small"><span>{l.qty} × {l.name}{l.sizeLabel ? ` · ${l.sizeLabel}` : ''}</span><span>{kes(l.lineTotalKes)}</span></div>)}
          <hr />
          <div class="row between"><span>Subtotal</span><span>{kes(q.subtotalKes)}</span></div>
          <div class="row between"><span>{delivery ? (q.place ? `Delivery (${km(q.place.distanceM)}, incl. KES ${s?.deliveryFee.baseKes ?? 20} base)` : 'Delivery (choose a place)') : 'Pickup'}</span><span>{delivery && !q.place ? '–' : kes(q.deliveryFeeKes)}</span></div>
          <div class="row between"><span>Service fee</span><span>{kes(q.serviceFeeKes)}</span></div>
          <div class="row between total"><span>Total</span><span class="lk-pop" key={q.totalKes}>{delivery && !q.place ? '–' : kes(q.totalKes)}</span></div>
          {q.problems.map((p, i) => <div key={i} class="alert">{p.message}</div>)}
        </section>
      )}

      {s && priced && (
        <section class="card pay">
          <h2 class="card-title">Pay with M-Pesa</h2>
          <ol class="steps-list">
            <li>Open M-Pesa → <b>Lipa na M-Pesa</b> → <b>Buy Goods and Services</b>.</li>
            <li>Till number <button class="copy" onClick={() => copy('till', s.tillNumber)}>{s.tillNumber} {copied === 'till' ? <IconCheck /> : <IconCopy />}</button></li>
            <li>Amount <button class="copy" onClick={() => copy('amt', String(q!.totalKes))}>{kes(q!.totalKes)} {copied === 'amt' ? <IconCheck /> : <IconCopy />}</button></li>
            <li>Enter the code from the M-Pesa message below.</li>
          </ol>
          <label>M-Pesa code<input class="code-input" autocapitalize="characters" autocomplete="off" maxLength={12} placeholder="e.g. SLK4H7XQ2P" value={f.code} onInput={(e) => setF({ ...f, code: e.currentTarget.value.toUpperCase() })} /></label>
          {f.code && !codeOk && <div class="hint warn">The code has 10 letters and numbers.</div>}
          <label class="check"><input type="checkbox" checked={f.agreed} onChange={(e) => setF({ ...f, agreed: e.currentTarget.checked })} /> I'm 18 or older and will show my ID at handover. The rider won't hand over to anyone under 18 or clearly drunk.</label>
          {error && <div class="alert lk-pop" role="alert">{error}</div>}
          <button class="block-btn maroon lk-cta" disabled={!ready} onClick={place_order}>{busy ? 'Placing your order…' : 'Place order'}</button>
          <p class="fine">We check your payment by hand, usually within 10 minutes.</p>
        </section>
      )}
      <Notice />
    </div>
  );
}
