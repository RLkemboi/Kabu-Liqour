import { useState } from 'preact/hooks';
import { useCatalog } from '../api/queries';
import type { SizeKey } from '../api/types';
import { Bottle } from '../components/Bottle';
import { Spinner, ErrorBox } from '../components/Bits';
import { IconBag, IconLeft } from '../components/Icons';
import { addToCart, cartCount } from '../state/cart';
import { kes } from '../lib/format';
import { back, go } from '../lib/router';
import { glowFor } from '../lib/bottles';

const SCALE: Record<SizeKey, number> = { QUARTER: 0.74, HALF: 0.87, MZINGA: 1 };

export function ProductPage({ slug }: { slug: string }) {
  const catalog = useCatalog();
  const product = catalog.data?.categories.flatMap((c) => c.products).find((p) => p.slug === slug);
  const firstInStock = product?.sizes.find((s) => s.inStock && s.size === 'MZINGA') || product?.sizes.find((s) => s.inStock) || product?.sizes[0];
  const [sizeId, setSizeId] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  if (catalog.isLoading) return <div class="page center-fill"><Spinner /></div>;
  if (catalog.error) return <div class="page"><ErrorBox error={catalog.error} retry={() => catalog.refetch()} /></div>;
  if (!product) return <div class="page"><p>That bottle isn't on the menu any more. <a href="#/">Back to the shop</a></p></div>;

  const size = product.sizes.find((s) => s.id === sizeId) || firstInStock!;
  const q = product.sizes.find((s) => s.size === 'QUARTER'), m = product.sizes.find((s) => s.size === 'MZINGA');
  const save = q && m ? q.priceKes * 3 - m.priceKes : 0;

  const add = () => {
    if (!size.inStock) return;
    addToCart({ type: 'single', productSizeId: size.id, qty });
    setAdded(true);
    setTimeout(() => { setAdded(false); }, 1200);
  };

  return (
    <main class="product">
      <header class="product-head">
        <button class="round glass" aria-label="Back to shop" onClick={() => back('/')}><IconLeft /></button>
        <div class="logo">LIQA KABU</div>
        <a class="round glass badge-wrap" href="#/cart" aria-label={`Cart, ${cartCount.value} items`}><IconBag />{cartCount.value > 0 && <span class="badge">{cartCount.value}</span>}</a>
      </header>
      <div class="product-stage">
        <div class="glow" style={{ background: `radial-gradient(circle, ${glowFor(product.slug)} 0%, transparent 65%)`, opacity: 0.5 }} />
        <div class="lk-float"><div class="lk-size" style={{ transform: `scale(${SCALE[size.size]})` }}>
          <Bottle slug={product.slug} name={product.name} imageUrl={product.imageUrl} videoUrl={product.videoUrl} kind={product.kind} height={300} play />
        </div></div>
        <div class="floor lk-floor" />
      </div>
      <section class="product-card">
        <div class="kicker dark">{product.kind} · {product.abv}%</div>
        <h1>{product.name}</h1>
        {product.description && <p class="muted">{product.description}</p>}
        <div class="sizes" role="group" aria-label="Choose a size">
          {product.sizes.map((s) => (
            <button key={s.id} class={'size' + (s.id === size.id ? ' on' : '')} aria-pressed={s.id === size.id} disabled={!s.inStock} onClick={() => setSizeId(s.id)}>
              <span class="size-name">{s.label}</span><span class="size-ml">{s.volumeMl} ml</span>
              <span class="size-price">{s.inStock ? kes(s.priceKes) : 'Out of stock'}</span>
              {s.size === 'MZINGA' && save > 0 && <span class="best">BEST VALUE</span>}
              {s.inStock && s.lowStock && <span class="few">Few left</span>}
            </button>
          ))}
        </div>
        {save > 0 && <p class="anchor-line">3 Quarters cost <s>{kes(q!.priceKes * 3)}</s>. A Mzinga is {kes(m!.priceKes)}: <b>save {kes(save)}</b>.</p>}
        <div class="row gap12 buy">
          <div class="stepper">
            <button aria-label="One less" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>−</button>
            <span aria-live="polite">{qty}</span>
            <button aria-label="One more" disabled={qty >= 20} onClick={() => setQty(qty + 1)}>+</button>
          </div>
          <button class={'cta lk-cta grow' + (added ? ' done' : '')} disabled={!size.inStock} onClick={added ? () => go('/cart') : add}>
            <span key={String(added)} class={added ? 'lk-pop' : ''}>{!size.inStock ? 'Out of stock' : added ? 'Added ✓ View cart' : `Add · ${kes(size.priceKes * qty)}`}</span>
          </button>
        </div>
        <p class="fine">Have your ID ready. Our rider checks it at the door. Drink responsibly.</p>
      </section>
    </main>
  );
}
