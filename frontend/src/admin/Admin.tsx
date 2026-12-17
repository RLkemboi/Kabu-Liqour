// Admin area (#/admin). Role ADMIN only; the server enforces it on every call. The admin code is asked at each sign-in.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { useQuery } from '@tanstack/preact-query';
import { api, ApiError } from '../api/client';
import type { Dashboard } from '../api/types';
import { enterAdminCode, isAdmin, session } from '../api/auth';
import { Spinner } from '../components/Bits';
import { go, route } from '../lib/router';
import { OrdersPage, OrderDetail } from './Orders';
import { StockPage } from './Stock';
import { BundlesPage } from './Bundles';
import { PlacesPage } from './Places';
import { SettingsPage } from './Settings';

const TABS = [['orders', 'Orders'], ['stock', 'Prices & stock'], ['bundles', 'Bundles'], ['places', 'Places'], ['settings', 'Settings']] as const;

export function AdminApp() {
  const s = session.value;
  if (!s?.user) { setTimeout(() => go('/signin?next=/admin'), 0); return null; }
  if (!isAdmin.value) return <div class="admin"><div class="admin-main"><h1>Admins only</h1><p>This account is a customer account. <a href="#/">Back to the shop</a></p></div></div>;
  if (s.needs.adminCode) return <AdminCode />;

  const parts = route.value.path.split('/').filter(Boolean); // ['admin', tab, id?]
  const tab = parts[1] || 'orders';
  let body: ComponentChildren;
  if (tab === 'orders' && parts[2]) body = <OrderDetail id={parts[2]} />;
  else if (tab === 'stock') body = <StockPage />;
  else if (tab === 'bundles') body = <BundlesPage />;
  else if (tab === 'places') body = <PlacesPage />;
  else if (tab === 'settings') body = <SettingsPage />;
  else body = <OrdersPage />;

  return (
    <div class="admin">
      <header class="admin-head">
        <a class="logo" href="#/admin">LIQA KABU <span class="admin-tag">ADMIN</span></a>
        <nav class="admin-tabs">{TABS.map(([k, label]) => <a key={k} href={`#/admin/${k}`} class={tab === k ? 'on' : ''}>{label}</a>)}</nav>
        <a class="small" href="#/">Shop ↗</a>
      </header>
      <Alerts />
      <main class="admin-main">{body}</main>
    </div>
  );
}

function Alerts() {
  const d = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: () => api<Dashboard>('/admin/dashboard'), refetchInterval: 60_000 });
  if (!d.data) return null;
  const list = [...d.data.alerts, ...d.data.blocks.filter((b) => b.code !== 'LICENCE_INVALID').map((b) => ({ level: 'amber', code: b.code, message: 'Customers see: ' + b.message }))];
  if (!list.length) return null;
  return <div class="admin-alerts">{list.map((a) => <div key={a.code} class={'admin-alert ' + a.level}>{a.message}{a.code === 'LOW_STOCK' && <a href="#/admin/stock"> See stock</a>}</div>)}</div>;
}

function AdminCode() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await enterAdminCode(code); } catch (x) { setErr(x instanceof ApiError ? x.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  return (
    <div class="page">
      <form class="form card" onSubmit={submit}>
        <h1 class="serif">Admin code</h1>
        <p class="muted">Enter the 6-digit admin code. You'll be asked again after 12 hours or a new sign-in.</p>
        <input class="code-input" inputMode="numeric" maxLength={6} value={code} onInput={(e) => setCode(e.currentTarget.value.replace(/\D/g, ''))} aria-label="Admin code" />
        {err && <div class="alert">{err}</div>}
        <button class="block-btn" disabled={code.length !== 6 || busy}>{busy ? 'Checking…' : 'Continue'}</button>
      </form>
    </div>
  );
}

export const AdminSpinner = () => <div class="center-fill"><Spinner /></div>;

/** Small helper: run an admin mutation, show its error, refresh queries. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); return true; } catch (e) { setError(e instanceof ApiError ? e.message + (e.details?.length ? ` (${e.details.map((d: any) => d.path + ': ' + d.message).join('; ')})` : '') : 'Something went wrong.'); return false; } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}
