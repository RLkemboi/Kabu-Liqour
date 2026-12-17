// Testing-phase access codes, same scheme as Kabu Eats (server/src/auth/access-code.js).
// Only a salted scrypt hash is stored (in an environment variable); the codes are never in the repo.
// Customers enter the shared customer code once. Admins enter the admin code at every sign-in and
// get a 12-hour proof tied to that sign-in session (sent as the x-access-proof header).
import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const CODE_PATTERN = /^\d{6}$/;
const KEY_LENGTH = 32;
const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const MAX_COST = 2 ** 17;
const MAX_MEMORY = 128 * 1024 * 1024;
const PROOF_TTL_MS = 12 * 60 * 60 * 1000;

export async function hashAccessCode(code) {
  if (!CODE_PATTERN.test(String(code))) throw new Error('Access codes are 6 digits.');
  const salt = randomBytes(16);
  const derived = await scrypt(String(code), salt, KEY_LENGTH, { N: COST, r: BLOCK_SIZE, p: PARALLELISM, maxmem: MAX_MEMORY });
  return ['scrypt', COST, BLOCK_SIZE, PARALLELISM, salt.toString('base64url'), derived.toString('base64url')].join('$');
}

/** True only for a six-digit code that matches the stored hash. Never throws. */
export async function verifyAccessCode(code, stored) {
  try {
    if (typeof code !== 'string' || !CODE_PATTERN.test(code)) return false;
    if (typeof stored !== 'string') return false;
    const [scheme, cost, blockSize, parallelism, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const N = Number(cost), r = Number(blockSize), p = Number(parallelism);
    if (![N, r, p].every(Number.isInteger) || N < 2 || N > MAX_COST || r < 1 || r > 32 || p < 1 || p > 4) return false;
    const expected = Buffer.from(hash, 'base64url');
    if (expected.length < 16 || expected.length > 128) return false;
    const actual = await scrypt(code, Buffer.from(salt, 'base64url'), expected.length, { N, r, p, maxmem: MAX_MEMORY });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Codes are required in production (fail closed when no hash is set), or wherever a hash is configured. */
export function accessPolicy({ env = process.env, proofSecret }) {
  const customerHash = clean(env.CUSTOMER_ACCESS_CODE_HASH);
  const adminHash = clean(env.ADMIN_ACCESS_CODE_HASH);
  const production = env.NODE_ENV === 'production';
  return {
    customerRequired: production || Boolean(customerHash),
    adminRequired: production || Boolean(adminHash),
    customerHash,
    adminHash,
    // Derived from a server secret (Supabase service-role key, or JWT_SECRET in local mode); not the secret itself.
    proofKey: proofSecret ? createHmac('sha256', proofSecret).update('liqa-kabu:admin-access-proof:v1').digest() : null
  };
}

const mac = (key, userId, sessionId, expiry) => createHmac('sha256', key).update(`admin|${userId}|${sessionId}|${expiry}`).digest('base64url');

export function issueAdminProof({ key, userId, sessionId, now = new Date(), ttlMs = PROOF_TTL_MS }) {
  if (!key || !userId || !sessionId) throw new Error('An admin proof needs a key, a user and a session.');
  const expiry = Math.floor((now.getTime() + ttlMs) / 1000);
  return `${expiry}.${mac(key, userId, sessionId, expiry)}`;
}

export function checkAdminProof({ key, proof, userId, sessionId, now = new Date() }) {
  if (!key || !userId || !sessionId || typeof proof !== 'string') return false;
  const [expiryText, given, extra] = proof.split('.');
  if (extra !== undefined || !given || !/^\d{1,12}$/.test(expiryText)) return false;
  const expiry = Number(expiryText);
  if (expiry * 1000 <= now.getTime()) return false;
  const expected = Buffer.from(mac(key, userId, sessionId, expiry));
  const actual = Buffer.from(given);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Per-account lockout: 8 wrong codes in 15 minutes gives 429 (same numbers as Kabu Eats).
export function createLockout({ windowMs = 15 * 60 * 1000, max = 8, maxTracked = 10000, now = () => Date.now() } = {}) {
  const failures = new Map();
  return {
    locked(key) {
      const e = failures.get(key);
      return Boolean(e && e.resetAt > now() && e.count >= max);
    },
    fail(key) {
      const t = now();
      if (failures.size >= maxTracked) {
        for (const [k, e] of failures) if (e.resetAt <= t) failures.delete(k);
      }
      const e = failures.get(key);
      if (!e || e.resetAt <= t) failures.set(key, { count: 1, resetAt: t + windowMs });
      else e.count += 1;
    },
    clear(key) { failures.delete(key); }
  };
}

function clean(v) { return typeof v === 'string' && v.trim() ? v.trim() : null; }
