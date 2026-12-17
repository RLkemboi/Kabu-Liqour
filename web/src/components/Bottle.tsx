// A bottle picture: the still photo, the turn video when `play` is on, or a drawn bottle when there's no photo.
import { useEffect, useRef, useState } from 'preact/hooks';
import { stillFor, videoFor } from '../lib/bottles';

type P = { slug: string; name: string; imageUrl?: string | null; videoUrl?: string | null; height: number; play?: boolean; kind?: string };

export function Bottle({ slug, name, imageUrl = null, videoUrl = null, height, play = false, kind = '' }: P) {
  const [noPhoto, setNoPhoto] = useState(false);
  const [noVideo, setNoVideo] = useState(false);
  const vid = useRef<HTMLVideoElement>(null);
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Safari/iPhone can't show VP9 video with transparency: stick to the still photo there.
  const canAlphaWebm = typeof navigator !== 'undefined' && !/^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const wantVideo = play && !reduced && !noVideo && canAlphaWebm;

  useEffect(() => { const v = vid.current; if (!v) return; if (wantVideo) v.play().catch(() => setNoVideo(true)); else v.pause(); }, [wantVideo]);

  if (noPhoto) return <DrawnBottle name={name} kind={kind} height={height} />;
  const still = stillFor({ slug, imageUrl });
  return (
    <div class="bottle" style={{ height }}>
      {wantVideo
        ? <video ref={vid} src={videoFor({ slug, videoUrl })} poster={still} muted loop playsInline autoPlay aria-label={`${name} bottle turning`} style={{ height }} onError={() => setNoVideo(true)} />
        : <img src={still} alt={`${name} bottle`} style={{ height }} loading="lazy" decoding="async" onError={() => setNoPhoto(true)} />}
    </div>
  );
}

// Plain drawn bottle in brand colours: shown until a real photo is added.
export function DrawnBottle({ name, kind, height }: { name: string; kind: string; height: number }) {
  const gin = /GIN/i.test(kind);
  const glass = gin ? ['#9FB4CC', '#F4F8FC', '#D6E2EE'] : ['#5B2A10', '#E7A55C', '#B8682A'];
  const short = name.split(' ')[0].toUpperCase().slice(0, 9);
  const id = 'g' + name.replace(/\W/g, '');
  return (
    <svg class="bottle" height={height} viewBox="0 0 80 192" role="img" aria-label={`${name} bottle (photo coming soon)`}>
      <defs><linearGradient id={id} x1="0" x2="1"><stop offset="0" stop-color={glass[0]} /><stop offset=".35" stop-color={glass[1]} /><stop offset=".7" stop-color={glass[2]} /><stop offset="1" stop-color={glass[0]} /></linearGradient></defs>
      <rect x="33" y="2" width="14" height="14" rx="2" fill="#7B1E2E" />
      <path d="M33 14h14v34c0 10 23 16 23 36v94a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10V84c0-20 23-26 23-36z" fill={`url(#${id})`} stroke="rgba(0,0,0,.25)" />
      <rect x="16" y="104" width="48" height="50" rx="3" fill="#F4EFE6" />
      <rect x="16" y="104" width="48" height="8" fill="#16246B" />
      <text x="40" y="133" text-anchor="middle" font-family="DM Serif Display, Georgia, serif" font-size="9" fill="#16246B">{short}</text>
      <text x="40" y="146" text-anchor="middle" font-family="Inter, sans-serif" font-size="5" fill="#7B1E2E" letter-spacing=".6">{gin ? 'GIN' : kind.split(' ').pop()}</text>
    </svg>
  );
}
