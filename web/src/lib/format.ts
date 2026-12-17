export const kes = (n: number) => 'KES ' + Math.round(n).toLocaleString('en-US');
export const km = (m: number) => (m / 1000).toFixed(1) + ' km';
export const SIZE_LABEL = { QUARTER: 'Quarter', HALF: 'Half', MZINGA: 'Mzinga' } as const;
export const SIZE_ML = { QUARTER: 250, HALF: 500, MZINGA: 750 } as const;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const NOTICE = 'Drink responsibly. Not for sale to persons under 18.';
