// Kenyan mobile numbers: 07XX / 01XX, or 254 / +254 followed by 7XX / 1XX.
// Stored as 2547XXXXXXXX or 2541XXXXXXXX. Returns null when invalid.
export function normalisePhone(input) {
  if (typeof input !== 'string') return null;
  const d = input.replace(/\D/g, '');
  if (/^0[17]\d{8}$/.test(d)) return '254' + d.slice(1);
  if (/^254[17]\d{8}$/.test(d)) return d;
  return null;
}
