// Sign in / create account, then the steps the server asks for: profile (date of birth) and the access code.
import { useState } from 'preact/hooks';
import { ApiError } from '../api/client';
import { devMode, enterAccessCode, normalisePhone, saveProfile, session, signIn, signUp } from '../api/auth';
import { TopBar, Notice } from '../components/Bits';
import { go, route } from '../lib/router';

const age = (dob: string) => {
  const b = new Date(dob + 'T00:00:00'), n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
};

export function SignInPage() {
  const next = route.value.query.get('next') || '/';
  const s = session.value;
  const step = !s ? 'form' : !s.user ? 'profile' : s.needs.accessCode ? 'code' : 'done';
  if (step === 'done') { setTimeout(() => go(next), 0); return null; }
  return (
    <div class="page">
      <TopBar title={step === 'form' ? 'Sign in to order' : 'One more step'} fallback="/cart" />
      {step === 'form' && <CredForm />}
      {step === 'profile' && <ProfileForm />}
      {step === 'code' && <CodeForm />}
      {devMode && <p class="fine">Development mode: accounts are stored by the local API, not Supabase.</p>}
      <Notice />
    </div>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

function CredForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [f, setF] = useState({ name: '', phone: '', dob: '', pw: '' });
  const { busy, error, run } = useSubmit();
  const up = mode === 'up';
  const phone = normalisePhone(f.phone);
  const a = /^\d{4}-\d{2}-\d{2}$/.test(f.dob) ? age(f.dob) : NaN;
  const problems = [
    f.phone && !phone ? 'Enter a Kenyan phone number, like 0712 345 678.' : '',
    up && Number.isFinite(a) && a < 18 ? 'You must be 18 or older to create an account.' : '',
    f.pw && f.pw.length < 8 ? 'Use at least 8 characters for your password.' : ''
  ].filter(Boolean);
  const ready = !!phone && f.pw.length >= 8 && (!up || (f.name.trim().length >= 2 && a >= 18 && a < 120));
  const submit = (e: Event) => {
    e.preventDefault();
    if (!ready || !phone) return;
    run(() => (up ? signUp({ phone, password: f.pw, name: f.name.trim(), dateOfBirth: f.dob }) : signIn(phone, f.pw)));
  };
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value });
  return (
    <form class="form lk-in" onSubmit={submit}>
      <div class="seg" role="group" aria-label="Sign in or sign up">
        <span class="seg-thumb" style={{ transform: up ? 'translateX(100%)' : 'none' }} />
        <button type="button" class={!up ? 'on' : ''} aria-pressed={!up} onClick={() => setMode('in')}>Sign in</button>
        <button type="button" class={up ? 'on' : ''} aria-pressed={up} onClick={() => setMode('up')}>Create account</button>
      </div>
      {up && <label>Your name<input autocomplete="name" value={f.name} onInput={set('name')} maxLength={80} /></label>}
      <label>Phone number<input type="tel" inputMode="tel" autocomplete="tel" placeholder="0712 345 678" value={f.phone} onInput={set('phone')} /></label>
      {up && <label>Date of birth<input type="date" value={f.dob} onInput={set('dob')} max={new Date().toISOString().slice(0, 10)} /><span class="hint">You must be 18 or older. We check this again at handover.</span></label>}
      <label>Password<input type="password" autocomplete={up ? 'new-password' : 'current-password'} value={f.pw} onInput={set('pw')} placeholder="At least 8 characters" /></label>
      {(error || problems[0]) && <div class="alert lk-pop" role="alert">{error || problems[0]}</div>}
      <button class="block-btn lk-cta" disabled={!ready || busy}>{busy ? 'Please wait…' : up ? 'Create account' : 'Sign in'}</button>
      {!up && <p class="fine">Forgot your password? Chat with us on WhatsApp and we'll help.</p>}
    </form>
  );
}

function ProfileForm() {
  const [f, setF] = useState({ name: '', dob: '' });
  const { busy, error, run } = useSubmit();
  const a = /^\d{4}-\d{2}-\d{2}$/.test(f.dob) ? age(f.dob) : NaN;
  const ready = f.name.trim().length >= 2 && a >= 18 && a < 120;
  return (
    <form class="form lk-in" onSubmit={(e) => { e.preventDefault(); if (ready) run(() => saveProfile(f.name.trim(), f.dob)); }}>
      <p>Add your name and date of birth to finish your account.</p>
      <label>Your name<input value={f.name} onInput={(e) => setF({ ...f, name: e.currentTarget.value })} /></label>
      <label>Date of birth<input type="date" value={f.dob} onInput={(e) => setF({ ...f, dob: e.currentTarget.value })} /></label>
      {(error || (Number.isFinite(a) && a < 18)) && <div class="alert" role="alert">{error || 'You must be 18 or older.'}</div>}
      <button class="block-btn lk-cta" disabled={!ready || busy}>{busy ? 'Saving…' : 'Continue'}</button>
    </form>
  );
}

function CodeForm() {
  const [code, setCode] = useState('');
  const { busy, error, run } = useSubmit();
  return (
    <form class="form lk-in" onSubmit={(e) => { e.preventDefault(); if (/^\d{6}$/.test(code)) run(() => enterAccessCode(code)); }}>
      <div class="note-card">Account ready. While we test, enter the 6-digit access code the store gave you. Text-message codes come later.</div>
      <label>Access code<input inputMode="numeric" autocomplete="one-time-code" maxLength={6} class="code-input" value={code} onInput={(e) => setCode(e.currentTarget.value.replace(/\D/g, ''))} /></label>
      {error && <div class="alert lk-pop" role="alert">{error}</div>}
      <button class="block-btn lk-cta" disabled={code.length !== 6 || busy}>{busy ? 'Checking…' : 'Continue'}</button>
    </form>
  );
}
