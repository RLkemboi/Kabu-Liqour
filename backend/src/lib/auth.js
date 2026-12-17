// Accounts: phone + password. Two modes, same API:
//  - supabase: Supabase Auth holds the password and issues the token (production, like Kabu Eats).
//  - local:    bcrypt hash in our users table and our own signed token (dev and tests, no internet needed).
// Either way the server, not the app, checks age, role and the access code.
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify, createRemoteJWKSet } from 'jose';
import { AppError, unauthorised, forbidden, conflict } from './errors.js';

const TOKEN_TTL = '7d';

export function createAuthProvider(cfg) {
  return cfg.authMode === 'supabase' ? supabaseProvider(cfg.supabase) : localProvider(cfg.jwtSecret);
}

function localProvider(secret) {
  const key = new TextEncoder().encode(secret);
  const sign = (userId) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
    .setIssuedAt().setExpirationTime(TOKEN_TTL).setIssuer('liqa-kabu').sign(key);
  return {
    mode: 'local',
    // Returns { authId, passwordHash }; the caller creates the users row.
    async register({ password }) {
      return { authId: randomUUID(), passwordHash: await bcrypt.hash(password, 12) };
    },
    async signIn({ user, password }) {
      // Compare even when the user is missing, so timing doesn't reveal which phones exist.
      const ok = await bcrypt.compare(password, user?.passwordHash || '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
      if (!user || !ok) throw unauthorised('Wrong phone number or password.');
      return { token: await sign(user.id) };
    },
    async issueToken(userId) { return { token: await sign(userId) }; },
    async verify(token) {
      const { payload } = await jwtVerify(token, key, { issuer: 'liqa-kabu' });
      return payload.sub;
    },
    async removeAuthUser() {}
  };
}

function supabaseProvider({ url, anonKey, serviceRoleKey, jwtSecret }) {
  const jwks = createRemoteJWKSet(new URL(url + '/auth/v1/.well-known/jwks.json'));
  const hsKey = jwtSecret ? new TextEncoder().encode(jwtSecret) : null;
  const call = async (path, { method = 'POST', key, body }) => {
    const r = await fetch(url + path, {
      method,
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  };
  return {
    mode: 'supabase',
    async register({ phone, password }) {
      // Admin API: creates a confirmed phone user without sending an SMS (no SMS at launch).
      const r = await call('/auth/v1/admin/users', { key: serviceRoleKey, body: { phone, password, phone_confirm: true } });
      if (!r.ok) {
        if (r.status === 422 || /already/i.test(JSON.stringify(r.data))) throw conflict('PHONE_TAKEN', 'An account with this phone number already exists. Sign in instead.');
        throw new AppError(502, 'AUTH_PROVIDER', 'Could not create the account right now. Please try again.');
      }
      return { authId: r.data.id, passwordHash: null };
    },
    async signIn({ phone, password }) {
      const r = await call('/auth/v1/token?grant_type=password', { key: anonKey, body: { phone, password } });
      if (!r.ok) throw unauthorised('Wrong phone number or password.');
      return { token: r.data.access_token, refreshToken: r.data.refresh_token, expiresIn: r.data.expires_in };
    },
    async issueToken() { return null; }, // client signs in again after sign-up
    async verify(token) {
      const opts = { audience: 'authenticated' };
      const { payload } = hsKey ? await jwtVerify(token, hsKey, opts) : await jwtVerify(token, jwks, opts);
      return payload.sub;
    },
    async removeAuthUser(authId) {
      await call('/auth/v1/admin/users/' + authId, { method: 'DELETE', key: serviceRoleKey }).catch(() => {});
    }
  };
}

// Express middleware factories.
export function authenticate({ provider, prisma }) {
  return async (req, _res, next) => {
    try {
      const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
      if (!m) throw unauthorised();
      let sub;
      try { sub = await provider.verify(m[1]); } catch { throw unauthorised('Your session has ended. Please sign in again.'); }
      const user = await prisma.user.findUnique({ where: { id: sub } });
      if (!user) throw unauthorised('Account not found. Please sign up.');
      req.user = user;
      next();
    } catch (e) { next(e); }
  };
}

export const requireAdmin = (req, _res, next) =>
  next(req.user?.role === 'ADMIN' ? undefined : forbidden());
