// One fetch wrapper for the whole app. The server decides prices and rules; this only carries requests.
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

type TokenSource = () => Promise<{ token: string | null; proof: string | null }>;
let tokenSource: TokenSource = async () => ({ token: null, proof: null });
export const setTokenSource = (fn: TokenSource) => { tokenSource = fn; };

export async function api<T>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false) {
    const { token, proof } = await tokenSource();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (proof) headers['x-access-proof'] = proof;
  }
  let res: Response;
  try {
    res = await fetch(BASE + '/api' + path, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    });
  } catch {
    throw new ApiError(0, 'NETWORK', "Can't reach LIQA KABU. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code || 'ERROR', e?.message || 'Something went wrong. Please try again.', e?.details);
  }
  return data as T;
}
