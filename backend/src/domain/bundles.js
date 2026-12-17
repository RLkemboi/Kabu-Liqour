// Bundle anchor = what the same bottles cost bought one by one. Computed on the server, never trusted from the app.
export function bundleAnchor(bundle) {
  const separateKes = bundle.items.reduce((s, it) => s + it.productSize.sellPriceKes * it.qty, 0);
  const saveKes = Math.max(0, separateKes - bundle.priceKes);
  const savePct = separateKes > 0 ? Math.round((saveKes / separateKes) * 100) : 0;
  return { separateKes, saveKes, savePct };
}

// How many of this bundle can be sold from current stock.
export function bundleAvailable(bundle) {
  if (!bundle.items.length) return 0;
  return Math.min(...bundle.items.map((it) =>
    it.productSize.active && it.productSize.product.active ? Math.floor(it.productSize.stockQty / it.qty) : 0));
}
