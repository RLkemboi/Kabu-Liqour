// Store settings: till, WhatsApp, licence (blocks sales when expired), sales mode switch, fees, legal hours.
import { useEffect, useState } from 'preact/hooks';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { api } from '../api/client';
import type { AdminSettings, Hours } from '../api/types';
import { DAYS } from '../lib/format';
import { AdminSpinner, useAction } from './Admin';

export function SettingsPage() {
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<{ settings: AdminSettings; hours: Hours[] }>('/admin/settings') });
  if (q.isLoading || !q.data) return <AdminSpinner />;
  return <><SettingsForm s={q.data.settings} /><HoursForm hours={q.data.hours} /></>;
}

function SettingsForm({ s }: { s: AdminSettings }) {
  const qc = useQueryClient();
  const act = useAction();
  const init = () => ({ ...s, licenceNo: s.licenceNo || '', licenceExpiry: s.licenceExpiry ? s.licenceExpiry.slice(0, 10) : '' });
  const [f, setF] = useState(init);
  const [saved, setSaved] = useState(false);
  useEffect(() => setF(init()), [s]);
  const set = (k: keyof typeof f, num = false) => (e: Event) => { const v = (e.currentTarget as HTMLInputElement).value; setF({ ...f, [k]: num ? +v.replace(/\D/g, '') : v }); };
  const save = () => act.run(async () => {
    await api('/admin/settings', { method: 'PATCH', body: {
      storeName: f.storeName, tillNumber: f.tillNumber, whatsappNumber: f.whatsappNumber,
      licenceNo: f.licenceNo.trim() || null, licenceExpiry: f.licenceExpiry || null,
      salesMode: f.salesMode, pickupEnabled: f.pickupEnabled, deliveryBaseKes: f.deliveryBaseKes, deliveryPerKmKes: f.deliveryPerKmKes,
      deliveryStepM: f.deliveryStepM, serviceFeeKes: f.serviceFeeKes, minAge: f.minAge
    } });
    await qc.invalidateQueries({ queryKey: ['admin'] });
    qc.invalidateQueries({ queryKey: ['store'] }); qc.invalidateQueries({ queryKey: ['places'] });
    setSaved(true); setTimeout(() => setSaved(false), 1500);
  });
  return (
    <section class="card form-grid">
      <h2 class="card-title span2">Store</h2>
      <div class="span2">
        <div class="label">SALES MODE</div>
        <div class="chips">
          <button class={'chip' + (f.salesMode === 'DELIVERY' ? ' on' : '')} onClick={() => setF({ ...f, salesMode: 'DELIVERY' })}>Ordering on</button>
          <button class={'chip' + (f.salesMode === 'SHOWCASE' ? ' on' : '')} onClick={() => setF({ ...f, salesMode: 'SHOWCASE' })}>Showcase only (no checkout)</button>
        </div>
        <div class="muted small">Use Showcase if online sales become illegal or you need to pause orders.</div>
      </div>
      <label>Store name<input value={f.storeName} onInput={set('storeName')} /></label>
      <label>M-Pesa till number<input inputMode="numeric" value={f.tillNumber} onInput={set('tillNumber')} /></label>
      <label>WhatsApp number (2547…)<input inputMode="numeric" value={f.whatsappNumber} onInput={set('whatsappNumber')} /></label>
      <label class="check"><input type="checkbox" checked={f.pickupEnabled} onChange={(e) => setF({ ...f, pickupEnabled: e.currentTarget.checked })} /> Allow pickup at the counter</label>
      <label>Licence number<input value={f.licenceNo} onInput={set('licenceNo')} /></label>
      <label>Licence expiry<input type="date" value={f.licenceExpiry} onInput={set('licenceExpiry')} /><span class={s.licence.valid ? 'muted small' : 'warn small'}>{s.licence.valid ? `${s.licence.daysLeft} days left` : 'Missing or expired: ordering is blocked'}</span></label>
      <label>Delivery base fee (KES)<input inputMode="numeric" value={f.deliveryBaseKes} onInput={set('deliveryBaseKes', true)} /></label>
      <label>Delivery per km (KES)<input inputMode="numeric" value={f.deliveryPerKmKes} onInput={set('deliveryPerKmKes', true)} /></label>
      <label>Round distance up to (m)<input inputMode="numeric" value={f.deliveryStepM} onInput={set('deliveryStepM', true)} /></label>
      <label>Service fee (KES)<input inputMode="numeric" value={f.serviceFeeKes} onInput={set('serviceFeeKes', true)} /></label>
      <label>Minimum age<input inputMode="numeric" value={f.minAge} onInput={set('minAge', true)} /><span class="muted small">The law says 18. It can't go lower.</span></label>
      {act.error && <div class="alert span2">{act.error}</div>}
      <div class="span2"><button class="btn" disabled={act.busy} onClick={save}>{saved ? 'Saved ✓' : 'Save settings'}</button></div>
    </section>
  );
}

function HoursForm({ hours }: { hours: Hours[] }) {
  const qc = useQueryClient();
  const act = useAction();
  const [rows, setRows] = useState<Hours[]>(() => [0, 1, 2, 3, 4, 5, 6].map((d) => hours.find((h) => h.weekday === d) || { weekday: d, opensAt: '10:00', closesAt: '24:00', closed: false }));
  const [saved, setSaved] = useState(false);
  const upd = (i: number, p: Partial<Hours>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = () => act.run(async () => {
    await api('/admin/hours', { method: 'PUT', body: rows });
    qc.invalidateQueries({ queryKey: ['admin'] }); qc.invalidateQueries({ queryKey: ['store'] });
    setSaved(true); setTimeout(() => setSaved(false), 1500);
  });
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <section class="card">
      <h2 class="card-title">Legal selling hours (Nairobi time)</h2>
      <p class="muted small">No orders outside these hours. Use 24:00 for midnight. A closing time earlier than opening runs past midnight. Confirm the hours with Nakuru County.</p>
      <table class="table compact">
        <tbody>{order.map((d) => { const i = rows.findIndex((r) => r.weekday === d); const r = rows[i]; return (
          <tr key={d}><td>{DAYS[d]}</td>
            <td><input class="time" value={r.opensAt} disabled={r.closed} onInput={(e) => upd(i, { opensAt: e.currentTarget.value })} aria-label={`${DAYS[d]} opens`} /></td>
            <td><input class="time" value={r.closesAt} disabled={r.closed} onInput={(e) => upd(i, { closesAt: e.currentTarget.value })} aria-label={`${DAYS[d]} closes`} /></td>
            <td><label class="check small"><input type="checkbox" checked={r.closed} onChange={(e) => upd(i, { closed: e.currentTarget.checked })} /> Closed</label></td></tr>); })}</tbody>
      </table>
      {act.error && <div class="alert">{act.error}</div>}
      <button class="btn" disabled={act.busy} onClick={save}>{saved ? 'Saved ✓' : 'Save hours'}</button>
    </section>
  );
}
