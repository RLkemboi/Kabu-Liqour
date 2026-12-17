// Kenyan mobile numbers, same rule as Kabu Eats normalisePhone:
// 07.., 01.., 7.., 1.., 254.. or +254.. become +2547XXXXXXXX / +2541XXXXXXXX (Supabase phone format).
// Returns null when it isn't a Kenyan mobile number.
export function normalisePhone(input) {
  if (typeof input !== 'string') return null;
  const digits = input.replace(/[^\d+]/g, '');
  const m = /^(?:\+?254|0)?([17]\d{8})$/.exec(digits);
  return m ? `+254${m[1]}` : null;
}
