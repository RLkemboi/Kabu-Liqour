// Tiny hash router: #/path?query. Works on Cloudflare Pages without server rewrites.
import { signal } from '@preact/signals';

const parse = () => {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs || '') };
};
export const route = signal(parse());
window.addEventListener('hashchange', () => { route.value = parse(); window.scrollTo(0, 0); });

export const go = (to: string) => { location.hash = to; };
export const back = (fallback = '/') => (history.length > 1 ? history.back() : go(fallback));
/** Matches "/p/:slug" style patterns; returns params or null. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/'), b = path.split('/');
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return out;
}
