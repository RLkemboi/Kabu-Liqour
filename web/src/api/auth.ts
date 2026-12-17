// Sign-in, same as Kabu Eats web/src/api/auth.ts: customers use phone + password with Supabase.
// Without VITE_SUPABASE_URL (local development) it uses the backend's dev sign-in (AUTH_MODE=local).
// The server then asks for: profile (name + date of birth), the customer access code, and for admins the admin code.
import { signal, computed } from '@preact/signals';
import type { SupabaseClient } from '@supabase/supabase-js';
import { api, setTokenSource, ApiError } from './client';
import type { MeResponse } from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const devMode = !SUPABASE_URL;

const DEV_KEY = 'lk.devToken';
const PROOF_KEY = 'lk.adminProof';

export const session = signal<MeResponse | null>(null);
export const authReady = signal(false);
export const me = computed(() => session.value?.user ?? null);
export const isAdmin = computed(() => me.value?.role === 'ADMIN');
/** Signed in with the profile done and no code steps left. */
export const canOrderAccount = computed(() => !!session.value?.user && !session.value.needs.accessCode);

let client: SupabaseClient | null = null;
async function supabase(): Promise<SupabaseClient> {
  if (!client) {
    // Loaded only when someone signs in, so browsing guests never download it.
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(SUPABASE_URL!, SUPABASE_KEY!, { auth: { persistSession: true, autoRefreshToken: true } });
  }
  return client;
}
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const hasStoredSupabaseSession = () => { try { return Object.keys(localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token')); } catch { return false; } };

async function currentToken(): Promise<string | null> {
  if (devMode) return read(DEV_KEY);
  if (!client && !hasStoredSupabaseSession()) return null;
  const { data } = await (await supabase()).auth.getSession();
  return data.session?.access_token ?? null;
}
setTokenSource(async () => ({ token: await currentToken(), proof: read(PROOF_KEY) }));

export async function refreshMe() {
  try {
    session.value = (await currentToken()) ? await api<MeResponse>('/auth/me') : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { write(DEV_KEY, null); session.value = null; }
    else throw e;
  } finally {
    authReady.value = true;
  }
  return session.value;
}

/** Kenyan numbers typed as 07.., 01.., 7.., 254.. or +254.. become +2547XXXXXXXX. Null when it isn't one. */
export function normalisePhone(input: string): string | null {
  const m = /^(?:\+?254|0)?([17]\d{8})$/.exec(input.replace(/[^\d+]/g, ''));
  return m ? `+254${m[1]}` : null;
}

export async function signIn(phone: string, password: string) {
  if (devMode) {
    const r = await api<{ token: string }>('/auth/dev/login', { body: { phone, password }, auth: false });
    write(DEV_KEY, r.token);
  } else {
    const { error } = await (await supabase()).auth.signInWithPassword({ phone, password });
    if (error) throw new ApiError(401, 'SIGN_IN', 'Wrong phone number or password.');
  }
  write(PROOF_KEY, null); // a new sign-in needs a new admin code
  return refreshMe();
}

/** Creates the sign-in, then the profile with date of birth (the server checks 18+). */
export async function signUp(input: { phone: string; password: string; name: string; dateOfBirth: string }) {
  if (devMode) {
    const r = await api<{ token: string }>('/auth/dev/signup', { body: { phone: input.phone, password: input.password }, auth: false });
    write(DEV_KEY, r.token);
  } else {
    const { data, error } = await (await supabase()).auth.signUp({ phone: input.phone, password: input.password, options: { data: { name: input.name } } });
    if (error) throw new ApiError(400, 'SIGN_UP', /registered|exists/i.test(error.message) ? 'An account with this phone number already exists. Sign in instead.' : error.message);
    if (!data.session) throw new ApiError(400, 'CONFIRM_PHONE', 'Phone confirmation is switched on in Supabase. Switch it off for launch (no SMS).');
  }
  await saveProfile(input.name, input.dateOfBirth);
}

export async function saveProfile(name: string, dateOfBirth: string) {
  try {
    await api('/auth/profile', { body: { name, dateOfBirth } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) await signOut(); // under age: the server removed the sign-in
    throw e;
  }
  return refreshMe();
}

export async function enterAccessCode(code: string) {
  await api('/auth/access-code', { body: { code } });
  if (client) await client.auth.refreshSession(); // picks up the server-written flag
  return refreshMe();
}

export async function enterAdminCode(code: string) {
  const r = await api<{ proof: string }>('/auth/admin-code', { body: { code } });
  write(PROOF_KEY, r.proof);
  return refreshMe();
}

export async function signOut() {
  write(DEV_KEY, null);
  write(PROOF_KEY, null);
  if (client) await client.auth.signOut();
  session.value = null;
}
