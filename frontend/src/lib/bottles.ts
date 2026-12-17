// Where a product's picture comes from: admin-set URL first, then /bottles/<slug>.webp|.webm (git-ignored
// test photos), and if neither loads, a drawn bottle (components/Bottle.tsx).
export const stillFor = (p: { slug: string; imageUrl: string | null }) => p.imageUrl || `/bottles/${p.slug}.webp`;
export const videoFor = (p: { slug: string; videoUrl: string | null }) => p.videoUrl || `/bottles/${p.slug}.webm`;

// Glow colour behind each bottle on Home (from the mockup).
const GLOW: Record<string, string> = {
  'jameson-original': '#B9D36A', 'hunters-choice': '#E3A04A', 'jack-daniels-no7': '#F0862E', 'jameson-black-barrel': '#E39A45',
  'kc-smooth': '#9FB8E8', 'kc-pineapple': '#F2C94C', 'kc-coconut': '#E8D9B8', 'captain-morgan-spiced': '#E39A45',
  'captain-morgan-muck-pit': '#9BD36A', 'dallas-gin': '#BFD3EA', 'dallas-brandy': '#E39A45', 'torrero-liqueur': '#E3A04A'
};
export const glowFor = (slug: string) => GLOW[slug] || '#9FB8E8';
