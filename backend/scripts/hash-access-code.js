// Prints the scrypt hash of a 6-digit access code, for CUSTOMER_ACCESS_CODE_HASH / ADMIN_ACCESS_CODE_HASH.
// Usage: node scripts/hash-access-code.js 123456
// Put the output in .env or the host's settings. Never commit it, never paste the code in chat.
import { hashAccessCode } from '../src/lib/access-code.js';

const code = process.argv[2];
if (!/^\d{6}$/.test(code || '')) {
  console.error('Give a 6-digit code.');
  process.exit(1);
}
console.log(await hashAccessCode(code));
