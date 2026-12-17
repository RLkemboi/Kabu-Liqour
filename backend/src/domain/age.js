import { nairobiParts } from './hours.js';

// Whole years between a date of birth (YYYY-MM-DD or Date at UTC midnight) and "now" in Nairobi.
export function ageOn(dateOfBirth, now = new Date()) {
  const dob = typeof dateOfBirth === 'string' ? new Date(dateOfBirth + 'T00:00:00Z') : dateOfBirth;
  if (Number.isNaN(dob.getTime())) return NaN;
  const n = nairobiParts(now);
  let age = n.year - dob.getUTCFullYear();
  const beforeBirthday = n.month < dob.getUTCMonth() + 1 || (n.month === dob.getUTCMonth() + 1 && n.day < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export function isOldEnough(dateOfBirth, minAge, now = new Date()) {
  const a = ageOn(dateOfBirth, now);
  return Number.isFinite(a) && a >= minAge;
}
