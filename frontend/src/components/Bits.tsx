import type { ComponentChildren } from 'preact';
import { NOTICE } from '../lib/format';
import { back } from '../lib/router';
import { IconLeft } from './Icons';

export const Notice = ({ dark = false }: { dark?: boolean }) => <p class={'notice' + (dark ? ' dark' : '')}>{NOTICE}</p>;

export function TopBar({ title, fallback = '/', right }: { title: string; fallback?: string; right?: ComponentChildren }) {
  return (
    <header class="topbar">
      <button class="round ghost" aria-label="Back" onClick={() => back(fallback)}><IconLeft /></button>
      <h1>{title}</h1>
      <div class="topbar-right">{right}</div>
    </header>
  );
}

export const Spinner = ({ label = 'Loading' }: { label?: string }) => <div class="spinner" role="status" aria-label={label}><span /></div>;

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Something went wrong.';
  return <div class="alert" role="alert">{msg}{retry && <button class="link" onClick={retry}>Try again</button>}</div>;
}

export const waLink = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
