// Bundles: admin sets the price; the server works out the "separate price" anchor and the saving.
import { useState } from 'preact/hooks';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { api } from '../api/client';
import type { AdminBundle, AdminProduct } from '../api/types';
import { kes, SIZE_LABEL } from '../lib/format';
import { AdminSpinner, useAction } from './Admin';

export function BundlesPage() {
  const q = useQuery({ queryKey: ['admin', 'bundles'], queryFn: () => api<AdminBundle[]>('/admin/bundles') });
  const [adding, setAdding] = useState(false);
  if (q.isLoading) return <AdminSpinner />;
  return (
    <>
      <div class="row between"><p class="muted">Home shows bundles first. Keep each bundle cheaper than buying its bottles one by one.</p><button class="btn" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'New bundle'}</button></div>
      {adding && <NewBundle onDone={() => setAdding(false)} />}
      {q.data?.map((b) => <BundleRow key={b.id} b={b} />)}
    </>
  );
}

function BundleRow({ b }: { b: AdminBundle }) {
  const qc = useQueryClient();
  const act = useAction();
  const [price, setPrice] = useState(String(b.priceKes));
  const save = (body: object) => act.run(async () => {
    await api(`/admin/bundles/${b.id}`, { method: 'PATCH', body });
    qc.invalidateQueries({ queryKey: ['admin', 'bundles'] }); qc.invalidateQueries({ queryKey: ['catalog'] });
  });
  return (
    <section class={'card' + (b.active ? '' : ' faded')}>
      <div class="row between wrap">
        <div><div class="strong">{b.name}</div><div class="muted small">{b.items.map((i) => `${i.qty} × ${i.productSize.product.name} ${SIZE_LABEL[i.productSize.size]}`).join(' + ')}</div></div>
        <label class="check small"><input type="checkbox" checked={b.active} onChange={() => save({ active: !b.active })} /> On sale</label>
      </div>
      <div class="row gap12 wrap baseline">
        <label class="inline">Bundle price KES <input class="num" inputMode="numeric" value={price} onInput={(e) => setPrice(e.currentTarget.value.replace(/\D/g, ''))} /></label>
        <span class="muted small">Separate price {kes(b.separateKes)} · saves {kes(Math.max(0, b.separateKes - +price))} ({b.separateKes ? Math.round(Math.max(0, b.separateKes - +price) / b.separateKes * 100) : 0}%) · can sell {b.available}</span>
        <button class="btn small" disabled={act.busy || !price || +price === b.priceKes} onClick={() => save({ priceKes: +price })}>Save</button>
      </div>
      {+price >= b.separateKes && <div class="warn small">This price saves the customer nothing.</div>}
      {act.error && <div class="alert">{act.error}</div>}
    </section>
  );
}

function NewBundle({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ['admin', 'products'], queryFn: () => api<AdminProduct[]>('/admin/products') });
  const act = useAction();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [items, setItems] = useState<{ productSizeId: number; qty: number }[]>([]);
  const sizes = (products.data || []).flatMap((p) => p.sizes.map((s) => ({ ...s, label: `${p.name} ${SIZE_LABEL[s.size]}` })));
  const separate = items.reduce((t, i) => t + (sizes.find((s) => s.id === i.productSizeId)?.sellPriceKes || 0) * i.qty, 0);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const create = () => act.run(async () => {
    await api('/admin/bundles', { body: { name: name.trim(), slug, priceKes: +price, items } });
    qc.invalidateQueries({ queryKey: ['admin', 'bundles'] }); qc.invalidateQueries({ queryKey: ['catalog'] });
    onDone();
  });
  return (
    <section class="card">
      <h2 class="card-title">New bundle</h2>
      <div class="row gap12 wrap">
        <label class="inline">Name <input value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
        <label class="inline">Price KES <input class="num" inputMode="numeric" value={price} onInput={(e) => setPrice(e.currentTarget.value.replace(/\D/g, ''))} /></label>
      </div>
      {items.map((it, i) => (
        <div key={i} class="row gap8">
          <select value={it.productSizeId} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, productSizeId: +e.currentTarget.value } : x)))}>
            {sizes.map((s) => <option key={s.id} value={s.id}>{s.label} · {kes(s.sellPriceKes)}</option>)}
          </select>
          <input class="num small-num" inputMode="numeric" value={it.qty} onInput={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: Math.max(1, +e.currentTarget.value.replace(/\D/g, '') || 1) } : x)))} aria-label="Quantity" />
          <button class="link" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button class="btn ghost small" disabled={!sizes.length} onClick={() => setItems([...items, { productSizeId: sizes[0].id, qty: 1 }])}>+ Add bottle</button>
      <div class="small">Separate price {kes(separate)}{price && ` · saves ${kes(Math.max(0, separate - +price))}`}</div>
      {act.error && <div class="alert">{act.error}</div>}
      <button class="btn" disabled={act.busy || name.trim().length < 2 || !price || !items.length} onClick={create}>Create bundle</button>
    </section>
  );
}
