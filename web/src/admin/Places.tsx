// Delivery places (Kabu Eats list). Distances are road metres from the store. Block any place near a school.
import { useState } from 'preact/hooks';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { api } from '../api/client';
import type { AdminPlace, AdminSettings } from '../api/types';
import { kes } from '../lib/format';
import { AdminSpinner, useAction } from './Admin';

const feeFor = (m: number, s?: AdminSettings) => {
  if (!s) return null;
  const steps = Math.max(1, Math.ceil(m / s.deliveryStepM));
  return Math.ceil((steps * s.deliveryStepM * s.deliveryPerKmKes) / 1000) + s.deliveryBaseKes;
};

export function PlacesPage() {
  const q = useQuery({ queryKey: ['admin', 'places'], queryFn: () => api<AdminPlace[]>('/admin/places') });
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<{ settings: AdminSettings }>('/admin/settings') });
  const qc = useQueryClient();
  const act = useAction();
  const [name, setName] = useState('');
  const [dist, setDist] = useState('');
  if (q.isLoading) return <AdminSpinner />;
  const add = () => act.run(async () => { await api('/admin/places', { body: { name: name.trim(), distanceM: +dist } }); setName(''); setDist(''); qc.invalidateQueries({ queryKey: ['admin', 'places'] }); qc.invalidateQueries({ queryKey: ['places'] }); });
  return (
    <>
      <p class="muted">Distances are placeholders from the Kabarak point until you measure real routes. Fee = KES {settings.data?.settings.deliveryBaseKes ?? 20} + KES {settings.data?.settings.deliveryPerKmKes ?? 25}/km, rounded up to {settings.data?.settings.deliveryStepM ?? 500} m.</p>
      <div class="table-wrap"><table class="table compact">
        <thead><tr><th>Place</th><th>Road metres</th><th>Fee</th><th>Blocked</th><th /></tr></thead>
        <tbody>{q.data?.map((p) => <PlaceRow key={p.id} p={p} fee={(m) => feeFor(m, settings.data?.settings)} />)}</tbody>
      </table></div>
      <section class="card">
        <h2 class="card-title">Add a place</h2>
        <div class="row gap8 wrap"><input placeholder="Name" value={name} onInput={(e) => setName(e.currentTarget.value)} /><input class="num" placeholder="Metres" inputMode="numeric" value={dist} onInput={(e) => setDist(e.currentTarget.value.replace(/\D/g, ''))} /><button class="btn" disabled={act.busy || !name.trim() || !dist} onClick={add}>Add</button></div>
        {act.error && <div class="alert">{act.error}</div>}
      </section>
    </>
  );
}

function PlaceRow({ p, fee }: { p: AdminPlace; fee: (m: number) => number | null }) {
  const qc = useQueryClient();
  const act = useAction();
  const [dist, setDist] = useState(String(p.distanceM));
  const [reason, setReason] = useState(p.blockReason || '');
  const save = (body: object) => act.run(async () => { await api(`/admin/places/${p.id}`, { method: 'PATCH', body }); qc.invalidateQueries({ queryKey: ['admin', 'places'] }); qc.invalidateQueries({ queryKey: ['places'] }); });
  const f = fee(+dist);
  return (
    <tr class={p.blocked ? 'faded' : ''}>
      <td>{p.name}</td>
      <td><input class="num" inputMode="numeric" value={dist} onInput={(e) => setDist(e.currentTarget.value.replace(/\D/g, ''))} /></td>
      <td>{f != null ? kes(f) : '–'}</td>
      <td>{p.blocked ? <span class="warn small">{p.blockReason}</span> : <input placeholder="Reason to block" value={reason} onInput={(e) => setReason(e.currentTarget.value)} />}</td>
      <td class="row gap8">
        <button class="btn small" disabled={act.busy || !dist || +dist === p.distanceM} onClick={() => save({ distanceM: +dist })}>Save</button>
        {p.blocked
          ? <button class="btn ghost small" disabled={act.busy} onClick={() => save({ blocked: false, blockReason: null })}>Unblock</button>
          : <button class="btn ghost small" disabled={act.busy || reason.trim().length < 3} onClick={() => save({ blocked: true, blockReason: reason.trim() })}>Block</button>}
        {act.error && <span class="warn small">{act.error}</span>}
      </td>
    </tr>
  );
}
