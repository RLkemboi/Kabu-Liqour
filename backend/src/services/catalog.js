import { bundleAnchor, bundleAvailable } from '../domain/bundles.js';

export const SIZE_INFO = {
  QUARTER: { label: 'Quarter', ml: 250 },
  HALF: { label: 'Half', ml: 500 },
  MZINGA: { label: 'Mzinga', ml: 750 }
};
const SIZE_ORDER = ['QUARTER', 'HALF', 'MZINGA'];

export const bundleInclude = { items: { include: { productSize: { include: { product: true } } } } };

// Customer-safe view of a product size: never includes buy price or exact stock.
export function publicSize(s) {
  return {
    id: s.id, size: s.size, label: SIZE_INFO[s.size].label, volumeMl: s.volumeMl,
    priceKes: s.sellPriceKes, inStock: s.active && s.stockQty > 0,
    lowStock: s.active && s.stockQty > 0 && s.stockQty <= s.lowStockAt
  };
}

export function publicBundle(b) {
  const { separateKes, saveKes, savePct } = bundleAnchor(b);
  return {
    id: b.id, slug: b.slug, name: b.name, description: b.description, imageUrl: b.imageUrl,
    priceKes: b.priceKes, separateKes, saveKes, savePct,
    inStock: b.active && bundleAvailable(b) > 0,
    items: b.items.map((it) => ({
      productSizeId: it.productSizeId, qty: it.qty,
      productName: it.productSize.product.name, size: it.productSize.size,
      sizeLabel: SIZE_INFO[it.productSize.size].label, unitPriceKes: it.productSize.sellPriceKes
    }))
  };
}

export async function getCatalog(db) {
  const [categories, bundles] = await Promise.all([
    db.category.findMany({
      where: { active: true }, orderBy: { sortOrder: 'asc' },
      include: { products: { where: { active: true }, orderBy: { sortOrder: 'asc' }, include: { sizes: { where: { active: true } } } } }
    }),
    db.bundle.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, include: bundleInclude })
  ]);
  return {
    sizes: SIZE_ORDER.map((k) => ({ size: k, ...SIZE_INFO[k] })),
    categories: categories.map((c) => ({
      id: c.id, slug: c.slug, name: c.name,
      products: c.products.filter((p) => p.sizes.length).map((p) => {
        const sizes = [...p.sizes].sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)).map(publicSize);
        return {
          id: p.id, slug: p.slug, name: p.name, kind: p.kind, abv: Number(p.abv),
          description: p.description, imageUrl: p.imageUrl, videoUrl: p.videoUrl,
          fromPriceKes: Math.min(...sizes.map((s) => s.priceKes)), sizes
        };
      })
    })),
    // Home defaults to Bundles, so they come first in the app.
    bundles: bundles.filter((b) => b.items.every((it) => it.productSize.active && it.productSize.product.active)).map(publicBundle)
  };
}
