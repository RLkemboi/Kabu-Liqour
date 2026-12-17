// Prices and stock per size (Quarter / Half / Mzinga). Buy price stays in admin; customers never see it.
import { useState } from 'preact/hooks';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { api } from '../api/client';
import type { AdminProduct, AdminSize } from '../api/types';
import { kes, SIZE_LABEL } from '../lib/format';
import { AdminSpinner, useAction } from './Admin';

export function StockPage() {
  const q = useQuery({ queryKey: ['admin', 'products'], queryFn: () => api<AdminProduct[]>('/admin/products') });
  if (q.isLoading) return <AdminSpinner />;
  return (
    <>
      <p class="muted">Change a number and press Save on that row. Every change is written to the audit log. Bundle "save" amounts update by themselves.</p>
      {q.data?.map((p) => <ProductBlock key={p.id} p={p} />)}
    </>
  );
}

function ProductBlock({ p }: { p: AdminProduct }) {
  const qc = useQueryClient();
  const act = useAction();
  const toggle = () => act.run(async () => { await api(`/admin/products/${p.id}`, { method: 'PATCH', body: { active: !p.active } }); qc.invalidateQueries({ queryKey: ['admin', 'products'] }); qc.invalidateQueries({ queryKey: ['catalog'] }); });
  return (
    <section class={'card' + (p.active ? '' : ' faded')}>
      <div class="row between wrap">
        <div><div class="strong">{p.name}</div><div class="muted small">{p.category.name} · {p.kind} · {String(p.abv)}%</div></div>
        <label class="check small"><input type="checkbox" checked={p.active} onChange={toggle} /> On sale</label>
      </div>
      <table class="table compact">
        <thead><tr><th>Size</th><th>Sell (KES)</th><th>Buy (KES)</th><th>Margin</th><th>In stock</th><th>Low at</th><th>On</th><th /></tr></thead>
        <tbody>{p.sizes.map((s) => <SizeRow key={s.id} s={s} />)}</tbody>
      </table>
      {act.error && <div class="alert">{act.error}</div>}
    </section>
  );
}

function SizeRow({ s }: { s: AdminSize }) {
  const qc = useQueryClient();
  const act = useAction();
  const [f, setF] = useState({ sell: String(s.sellPriceKes), buy: String(s.buyPriceKes), stock: String(s.stockQty), low: String(s.lowStockAt), active: s.active });
  const [saved, setSaved] = useState(false);
  const dirty = +f.sell !== s.sellPriceKes || +f.buy !== s.buyPriceKes || +f.stock !== s.stockQty || +f.low !== s.lowStockAt || f.active !== s.active;
  const valid = [f.sell, f.buy, f.stock, f.low].every((v) => /^\d+$/.test(v));
  const save = () => act.run(async () => {
    await api(`/admin/sizes/${s.id}`, { method: 'PATCH', body: { sellPriceKes: +f.sell, buyPriceKes: +f.buy, stockQty: +f.stock, lowStockAt: +f.low, active: f.active } });
    await qc.invalidateQueries({ queryKey: ['admin', 'products'] });
    qc.invalidateQueries({ queryKey: ['catalog'] });
    qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    setSaved(true); setTimeout(() => setSaved(false), 1500);
  });
  const num = (k: 'sell' | 'buy' | 'stock' | 'low') => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value.replace(/\D/g, '') });
  const low = +f.stock <= +f.low;
  return (
    <tr>
      <td>{SIZE_LABEL[s.size]} <span class="muted small">{s.volumeMl} ml</span></td>
      <td><input class="num" inputMode="numeric" value={f.sell} onInput={num('sell')} aria-label="Sell price" /></td>
      <td><input class="num" inputMode="numeric" value={f.buy} onInput={num('buy')} aria-label="Buy price" /></td>
      <td class={+f.sell <= +f.buy ? 'warn' : 'muted'}>{kes(+f.sell - +f.buy)}</td>
      <td><input class={'num' + (low ? ' low' : '')} inputMode="numeric" value={f.stock} onInput={num('stock')} aria-label="Stock" /></td>
      <td><input class="num small-num" inputMode="numeric" value={f.low} onInput={num('low')} aria-label="Low stock level" /></td>
      <td><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.currentTarget.checked })} aria-label="Size on sale" /></td>
      <td>{saved ? <span class="ok">Saved ✓</span> : <button class="btn small" disabled={!dirty || !valid || act.busy} onClick={save}>Save</button>}{act.error && <div class="warn small">{act.error}</div>}</td>
    </tr>
  );
}
