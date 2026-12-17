// M-Pesa transaction codes are 10 letters and digits, e.g. SLK4H7XQ2P.
// Returns the upper-case code, or null when it can't be one.
export function normaliseMpesaCode(input) {
  if (typeof input !== 'string') return null;
  const c = input.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(c)) return null;
  if (!/[A-Z]/.test(c) || !/\d/.test(c)) return null; // real codes mix both
  return c;
}
