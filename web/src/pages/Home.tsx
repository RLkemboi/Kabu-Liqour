// Home: full-screen, calm, Bundles first (locked by Lakson 17 Dec). Sliding carousel that follows the finger,
// neighbours peek at 70%, rubber-band at the ends. Singles go to the Product page to pick a size.
import { useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { useCatalog, useStore } from '../api/queries';
import type { Bundle, Product } from '../api/types';
import { Bottle } from '../components/Bottle';
import { Notice, Spinner, ErrorBox } from '../components/Bits';
import { IconBag, IconFilter, IconLeft, IconRight, IconUser } from '../components/Icons';
import { addToCart, cartCount } from '../state/cart';
import { glowFor } from '../lib/bottles';
import { kes } from '../lib/format';
import { go } from '../lib/router';

type Mode = 'bundle' | 'single';
// Remembered while the app is open, so coming back from a product keeps your place.
const view = signal<{ mode: Mode; active: number; types: string[]; lo: number; hi: number | null }>({ mode: 'bundle', active: 0, types: [], lo: 0, hi: null });

type Slide = { key: string; name: string; kind: string; sub: string; price: number; note: string; anchor?: number; glow: string; cats: string[]; product?: Product & { cat: string }; bundle?: Bundle; parts?: (Product & { cat: string })[]; inStock: boolean };

const SW = 180; // slide width in px

export function Home() {
  const catalog = useCatalog();
  const store = useStore();
  const v = view.value;
  const set = (patch: Partial<typeof v>) => { view.value = { ...view.value, ...patch }; };
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [added, setAdded] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; horiz: boolean | null } | null>(null);

  const data = catalog.data;
  const { pool, cats } = useMemo(() => {
    if (!data) return { pool: [] as Slide[], cats: [] as { slug: string; name: string }[] };
    const all = data.categories.flatMap((c) => c.products.map((p) => ({ ...p, cat: c.slug })));
    const bySize = new Map(all.flatMap((p) => p.sizes.map((s) => [s.id, p] as const)));
    const singles: Slide[] = all.map((p) => {
      const mz = p.sizes.find((s) => s.size === 'MZINGA');
      return { key: 'p' + p.id, name: p.name, kind: p.kind, sub: `${p.abv}% · Quarter, Half or Mzinga`, price: p.fromPriceKes,
        note: mz ? `Mzinga ${kes(mz.priceKes)}` : '', glow: glowFor(p.slug), cats: [p.cat], product: p, inStock: p.sizes.some((s) => s.inStock) };
    });
    const bundles: Slide[] = data.bundles.map((b) => {
      const parts = b.items.map((it) => bySize.get(it.productSizeId)).filter(Boolean) as (Product & { cat: string })[];
      return { key: 'b' + b.id, name: b.name, kind: `BUNDLE · ${b.items.reduce((s, i) => s + i.qty, 0)} BOTTLES`,
        sub: b.items.map((i) => `${i.qty > 1 ? i.qty + ' × ' : ''}${i.productName} ${i.sizeLabel}`).join(' + '),
        price: b.priceKes, anchor: b.saveKes > 0 ? b.separateKes : undefined, note: b.saveKes > 0 ? `You save ${kes(b.saveKes)}` : '',
        glow: parts[0] ? glowFor(parts[0].slug) : '#9FB8E8', cats: parts.map((p) => p.cat), bundle: b, parts, inStock: b.inStock };
    });
    return { pool: v.mode === 'single' ? singles : bundles, cats: data.categories.map((c) => ({ slug: c.slug, name: c.name })) };
  }, [data, v.mode]);

  const rMax = Math.max(500, Math.ceil(Math.max(0, ...pool.map((s) => s.price)) / 500) * 500);
  const hi = v.hi == null || v.hi > rMax ? rMax : v.hi;
  const lo = Math.min(v.lo, hi);
  const list = pool.filter((s) => (!v.types.length || s.cats.some((c) => v.types.includes(c))) && s.price >= lo && s.price <= hi);
  const n = list.length;
  const active = Math.min(v.active, Math.max(0, n - 1));
  const cur = list[active];
  const filterCount = v.types.length + (lo > 0 || hi < rMax ? 1 : 0);

  const goTo = (i: number) => { if (i >= 0 && i < n) set({ active: i }); };

  // Pointer drag: horizontal moves the carousel; vertical is left to the page.
  const onDown = (e: PointerEvent) => { if ((e.target as Element).closest('.sheet, .shade, input')) return; start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, horiz: null }; };
  const onMove = (e: PointerEvent) => {
    const s = start.current; if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.horiz === null && Math.hypot(dx, dy) > 8) s.horiz = Math.abs(dx) > Math.abs(dy);
    if (s.horiz) { setDragging(true); setDrag(dx); }
  };
  const onUp = () => {
    const s = start.current; start.current = null;
    if (!s?.horiz) { setDragging(false); setDrag(0); return; }
    const steps = Math.round(-drag / SW) || (Math.abs(drag) > 40 ? -Math.sign(drag) : 0);
    setDragging(false); setDrag(0);
    goTo(Math.max(0, Math.min(n - 1, active + steps)));
  };

  const addBundle = () => {
    if (!cur?.bundle || !cur.inStock) return;
    addToCart({ type: 'bundle', bundleId: cur.bundle.id, qty: 1 });
    setAdded(true); setTimeout(() => setAdded(false), 1400);
  };

  const status = store.data;
  const statusLine = !status ? '' : status.canOrder ? `Open now · till ${closesToday(status.hours)}` : status.blocks[0]?.message || 'Ordering paused';

  let dx = drag;
  if ((active === 0 && dx > 0) || (active === n - 1 && dx < 0)) dx *= 0.35; // rubber band
  const trans = dragging ? 'none' : 'transform .6s var(--ease), opacity .6s ease, filter .6s ease';

  return (
    <main class="home" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <header class="home-head">
        <div><div class="logo">LIQA KABU</div>{statusLine && <div class="open-line"><span class={'dot' + (status?.canOrder ? '' : ' off')} />{statusLine}</div>}</div>
        <div class="row gap8">
          <a class="round glass" href="#/account" aria-label="Your account"><IconUser /></a>
          <a class="round glass badge-wrap" href="#/cart" aria-label={`Cart, ${cartCount.value} items`}><IconBag />{cartCount.value > 0 && <span class="badge lk-pop" key={cartCount.value}>{cartCount.value}</span>}</a>
        </div>
      </header>

      <div class="mode-row">
        <div class="switch" role="group" aria-label="Bundles or singles">
          <span class="switch-thumb" style={{ transform: v.mode === 'single' ? 'translateX(100%)' : 'none' }} />
          <button aria-pressed={v.mode === 'bundle'} class={v.mode === 'bundle' ? 'on' : ''} onClick={() => set({ mode: 'bundle', active: 0, hi: null, lo: 0 })}>Bundles</button>
          <button aria-pressed={v.mode === 'single'} class={v.mode === 'single' ? 'on' : ''} onClick={() => set({ mode: 'single', active: 0, hi: null, lo: 0 })}>Singles</button>
        </div>
        <button class={'round filter-btn' + (filterCount ? ' on' : '')} aria-label={`Filters, ${filterCount} active`} onClick={() => setSheet(true)}><IconFilter /></button>
      </div>

      {catalog.isLoading && <div class="center-fill"><Spinner /></div>}
      {catalog.error && <div class="center-fill"><ErrorBox error={catalog.error} retry={() => catalog.refetch()} /></div>}

      {data && n === 0 && (
        <div class="empty lk-in">
          <h2>Nothing in that range</h2>
          <p>Widen the price range or pick another type.</p>
          <button class="pill light" onClick={() => set({ types: [], lo: 0, hi: null, active: 0 })}>CLEAR FILTERS</button>
        </div>
      )}

      {n > 0 && (
        <>
          <div class="stage" aria-roledescription="carousel">
            {list.map((s, i) => {
              const o = i - active + dx / SW, ao = Math.min(Math.abs(o), 1.6);
              if (Math.abs(o) > 2.5) return null; // only render what can be seen
              return (
                <div key={s.key} class="slide" role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${s.name}`} aria-hidden={i !== active}
                  style={{ transform: `translateX(${o * SW}px) scale(${1 - 0.3 * Math.min(ao, 1)})`, opacity: Math.max(0, 1 - 0.5 * ao), filter: `brightness(${1 - 0.45 * Math.min(ao, 1)})`, transition: trans }}
                  onClick={() => i !== active && goTo(i)}>
                  <div class="glow" style={{ background: `radial-gradient(circle, ${s.glow} 0%, transparent 65%)`, opacity: 0.55 * (1 - Math.min(ao, 1)) }} />
                  <div class="floor lk-floor" />
                  <div class="float lk-float">
                    {s.bundle ? (
                      <div class="bundle-stack">
                        {(s.parts || []).slice(0, 3).map((p, j) => {
                          const it = s.bundle!.items[j];
                          const sc = it?.size === 'QUARTER' ? 0.74 : it?.size === 'HALF' ? 0.87 : 1;
                          return <div key={j} style={{ zIndex: 10 - j, marginLeft: j ? -34 : 0 }}><Bottle slug={p.slug} name={p.name} imageUrl={p.imageUrl} kind={p.kind} height={Math.round(250 * sc * (s.parts!.length > 2 ? 0.88 : 1))} /></div>;
                        })}
                      </div>
                    ) : (
                      <Bottle slug={s.product!.slug} name={s.name} imageUrl={s.product!.imageUrl} videoUrl={s.product!.videoUrl} kind={s.kind} height={270} play={i === active && !dragging} />
                    )}
                  </div>
                  {!s.inStock && <div class="sold-out">Out of stock</div>}
                </div>
              );
            })}
          </div>

          <button class="round glass nav prev" aria-label="Previous" disabled={active === 0} onClick={() => goTo(active - 1)}><IconLeft /></button>
          <button class="round glass nav next" aria-label="Next" disabled={active === n - 1} onClick={() => goTo(active + 1)}><IconRight /></button>

          <div class="dots" aria-hidden="true">{list.slice(0, 12).map((_, i) => <span key={i} class={i === active ? 'on' : ''} />)}</div>

          <div class="info lk-swap" key={cur.key}>
            <div class="kicker">{cur.kind}</div>
            <h1>{cur.name}</h1>
            <div class="sub">{cur.sub}</div>
          </div>

          <div class="buy-row">
            <div>
              <div class="row baseline gap8"><span class="price">{v.mode === 'single' ? 'From ' : ''}{kes(cur.price)}</span>{cur.anchor && <s class="anchor">{kes(cur.anchor)}</s>}</div>
              <div class={'price-note' + (cur.bundle ? ' save' : '')}>{cur.note}</div>
            </div>
            {cur.bundle
              ? <button class={'cta lk-cta' + (added ? ' done' : '')} disabled={!cur.inStock} onClick={addBundle}><span class={added ? 'lk-pop' : ''} key={String(added)}>{!cur.inStock ? 'Out of stock' : added ? 'Added ✓' : 'Add bundle'}</span></button>
              : <button class="cta light lk-cta" onClick={() => go('/p/' + cur.product!.slug)}>Choose size</button>}
          </div>
        </>
      )}

      <Notice dark />

      <div class={'shade' + (sheet ? ' show' : '')} onClick={() => setSheet(false)} aria-hidden="true" />
      <div class={'sheet' + (sheet ? ' show' : '')} role="dialog" aria-label="Filters" aria-hidden={!sheet}>
        <div class="grab" aria-hidden="true" />
        <div class="row between"><h2 class="serif">Filters</h2><button class="link" onClick={() => set({ types: [], lo: 0, hi: null, active: 0 })}>Clear all</button></div>
        <div class="label">TYPE OF LIQUOR</div>
        <div class="chips">
          {cats.map((c) => {
            const on = v.types.includes(c.slug);
            return <button key={c.slug} class={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set({ types: on ? v.types.filter((t) => t !== c.slug) : [...v.types, c.slug], active: 0 })}>{c.name}</button>;
          })}
        </div>
        <div class="row between baseline"><div class="label">PRICE RANGE</div><strong class="maroon">{kes(lo)} – {kes(hi)}</strong></div>
        <div class="hint">{v.mode === 'single' ? 'Starting prices (Quarter size)' : 'Bundle prices'}</div>
        <div class="range2">
          <div class="track" />
          <div class="fill" style={{ left: `calc(13px + (100% - 26px) * ${lo / rMax})`, width: `calc((100% - 26px) * ${(hi - lo) / rMax})` }} />
          <input type="range" aria-label="Lowest price" min={0} max={rMax} step={50} value={lo} onInput={(e) => set({ lo: Math.min(+e.currentTarget.value, hi), active: 0 })} />
          <input type="range" aria-label="Highest price" min={0} max={rMax} step={50} value={hi} onInput={(e) => set({ hi: Math.max(+e.currentTarget.value, lo), active: 0 })} />
        </div>
        <div class="row between hint"><span>KES 0</span><span>{kes(rMax)}</span></div>
        <button class="block-btn" onClick={() => setSheet(false)}>{n ? `Show ${n} ${v.mode === 'single' ? (n === 1 ? 'bottle' : 'bottles') : n === 1 ? 'bundle' : 'bundles'}` : 'No matches yet'}</button>
      </div>
    </main>
  );
}

function closesToday(hours: { weekday: number; opensAt: string; closesAt: string; closed: boolean }[]) {
  const wd = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Nairobi' })).getDay();
  const h = hours.find((x) => x.weekday === wd);
  if (!h) return 'late';
  return h.closesAt === '24:00' || h.closesAt === '00:00' ? 'midnight' : h.closesAt;
}
