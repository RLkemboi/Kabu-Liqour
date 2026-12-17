import { useCatalog, useQuote } from '../api/queries';
import { TopBar, Spinner, ErrorBox, Notice } from '../components/Bits';
import { Bottle } from '../components/Bottle';
import { cart, setQty, checkoutChoice } from '../state/cart';
import { canOrderAccount, session } from '../api/auth';
import { kes } from '../lib/format';
import { go } from '../lib/router';

export function CartPage() {
  const items = cart.value;
  const catalog = useCatalog();
  const quote = useQuote(items, checkoutChoice.value.fulfilment, checkoutChoice.value.placeId);
  const products = catalog.data?.categories.flatMap((c) => c.products) || [];
  const slugForSize = (id?: number) => products.find((p) => p.sizes.some((s) => s.id === id));
  const firstPart = (bundleId?: number) => { const b = catalog.data?.bundles.find((x) => x.id === bundleId); return slugForSize(b?.items[0]?.productSizeId); };

  const next = () => {
    if (canOrderAccount.value) go('/checkout');
    else go('/signin?next=/checkout');
  };

  if (!items.length) return (
    <div class="page">
      <TopBar title="Your cart" />
      <div class="empty-light"><h2 class="serif">Your cart is empty</h2><p class="muted">Start with a bundle: it's the best value.</p><a class="cta lk-cta" href="#/">Browse the shop</a></div>
      <Notice />
    </div>
  );

  const q = quote.data;
  return (
    <div class="page">
      <TopBar title="Your cart" />
      {quote.isLoading && <Spinner />}
      {quote.error && <ErrorBox error={quote.error} retry={() => quote.refetch()} />}
      {q && (
        <>
          <ul class="lines">
            {q.lines.map((l) => {
              const ref = items.find((i) => (l.type === 'single' ? i.type === 'single' && i.productSizeId === l.productSizeId : i.type === 'bundle' && i.bundleId === l.bundleId))!;
              const p = l.type === 'single' ? slugForSize(l.productSizeId) : firstPart(l.bundleId);
              const problem = q.problems.find((x) => (l.type === 'single' && x.productSizeId === l.productSizeId));
              return (
                <li key={(l.type) + (l.productSizeId || l.bundleId)} class="line lk-in">
                  <div class="thumb">{p && <Bottle slug={p.slug} name={p.name} imageUrl={p.imageUrl} kind={p.kind} height={64} />}</div>
                  <div class="grow">
                    <div class="line-name">{l.name}{l.sizeLabel && <span class="muted"> · {l.sizeLabel}</span>}</div>
                    <div class="muted small">{l.type === 'bundle' ? 'Bundle · ' : ''}{kes(l.unitSellPriceKes)} each</div>
                    {problem && <div class="warn small">{problem.message}</div>}
                  </div>
                  <div class="stepper small">
                    <button aria-label={`One less ${l.name}`} onClick={() => setQty(ref, ref.qty - 1)}>−</button>
                    <span>{ref?.qty}</span>
                    <button aria-label={`One more ${l.name}`} disabled={ref?.qty >= 20} onClick={() => setQty(ref, ref.qty + 1)}>+</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {q.problems.filter((p) => !p.productSizeId || !q.lines.some((l) => l.productSizeId === p.productSizeId)).map((p, i) => <div key={i} class="alert">{p.message}{p.ref && <button class="link" onClick={() => setQty(p.ref!, 0)}>Remove it</button>}</div>)}
          <div class="totals">
            <div class="row between"><span>Subtotal</span><span>{kes(q.subtotalKes)}</span></div>
            <div class="row between muted"><span>Delivery</span><span>Chosen at checkout</span></div>
          </div>
          {!q.canOrder && q.blocks[0] && <div class="alert">{q.blocks[0].message}</div>}
          <button class="block-btn maroon lk-cta" disabled={!q.canOrder && q.problems.length > 0} onClick={next}>
            {session.value?.user ? 'Go to checkout' : 'Sign in to check out'}
          </button>
        </>
      )}
      <Notice />
    </div>
  );
}
