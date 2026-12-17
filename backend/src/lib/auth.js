// Who is calling? Same model as Kabu Eats (server/src/auth/identity-service.js + token-verifier.js):
// the browser signs up and signs in with Supabase Auth (phone + password); the API only verifies
// the Supabase access token and maps it to our User row. LIQA differences: date of birth (18+)
// is required before a profile exists, and there are only two roles, ADMIN and CUSTOMER.
//
// AUTH_MODE=local swaps Supabase for tokens this API signs itself (dev and tests only).
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { AppError, unauthorised } from './errors.js';
import { checkAdminProof } from './access-code.js';
import { normalisePhone } from '../domain/phone.js';

const MAX_TOKEN_LENGTH = 8192;
const MAX_NAME_LENGTH = 80;

// ---------- Token verifiers: verify(token) -> claims | null, never throws ----------

export function supabaseVerifier({ url }) {
  const base = url.replace(/\/+$/, '');
  const keys = createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`));
  return {
    async verify(token) {
      if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) return null;
      try {
        const { payload } = await jwtVerify(token, keys, {
          issuer: `${base}/auth/v1`, audience: 'authenticated', algorithms: ['ES256', 'RS256'], clockTolerance: 5
        });
        if (typeof payload.sub !== 'string' || !payload.sub || payload.is_anonymous === true) return null;
        const phone = clean(payload.phone);
        return {
          userId: payload.sub,
          phone: phone ? normalisePhone(phone.startsWith('+') ? phone : '+' + phone) : null,
          // Supabase only puts a phone in the token once it is confirmed; a present-but-null confirmed_at wins.
          phoneConfirmed: Boolean(phone) && payload.phone_confirmed_at !== null,
          name: cleanName(payload.user_metadata?.name),
          sessionId: clean(payload.session_id),
          accessVerified: payload.app_metadata?.access_code_ok === true // only the server can write app_metadata
        };
      } catch {
        return null;
      }
    }
  };
}

const LOCAL_ISSUER = 'liqa-kabu-local';
export function localVerifier({ secret }) {
  const key = new TextEncoder().encode(secret);
  return {
    async sign({ userId, phone }) {
      return new SignJWT({ phone, sid: randomUUID() }).setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
        .setIssuer(LOCAL_ISSUER).setIssuedAt().setExpirationTime('7d').sign(key);
    },
    async verify(token) {
      if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) return null;
      try {
        const { payload } = await jwtVerify(token, key, { issuer: LOCAL_ISSUER, algorithms: ['HS256'] });
        return { userId: payload.sub, phone: payload.phone, phoneConfirmed: true, name: null, sessionId: payload.sid, accessVerified: false };
      } catch {
        return null;
      }
    }
  };
}

// ---------- Express middleware ----------

const BEARER = /^Bearer\s+(\S+)$/i;
const fail = (status, code, message) => new AppError(status, code, message);

/** Valid token required. Sets req.claims and req.user (null until the profile with date of birth exists). */
export function identify({ verifier, prisma }) {
  return async (req, _res, next) => {
    try {
      const token = BEARER.exec(req.get('authorization') || '')?.[1];
      const claims = token ? await verifier.verify(token) : null;
      if (!claims) throw unauthorised('Sign in to continue.');
      if (!claims.phoneConfirmed || !claims.phone) throw unauthorised('Confirm your phone number to continue.');
      let user = await prisma.user.findUnique({ where: { id: claims.userId } });
      // Staff match payments by phone, so a confirmed phone change must reach our row (as in Kabu Eats).
      if (user && user.phone !== claims.phone) {
        try {
          user = await prisma.user.update({ where: { id: user.id }, data: { phone: claims.phone } });
        } catch (e) {
          if (e.code === 'P2002') throw fail(409, 'ACCOUNT_CONFLICT', 'An account already uses that phone number.');
          throw e;
        }
      }
      req.claims = claims;
      req.user = user;
      next();
    } catch (e) { next(e); }
  };
}

export const isAccessVerified = (req) => req.claims?.accessVerified === true || req.user?.accessVerified === true;

/** Profile (with date of birth) required, plus the customer access code when the policy asks for it. */
export function requireCustomer({ policy }) {
  return (req, _res, next) => {
    if (!req.user) return next(fail(403, 'PROFILE_REQUIRED', 'Add your name and date of birth to continue.'));
    if (policy.customerRequired && !isAccessVerified(req)) return next(fail(403, 'ACCESS_CODE_REQUIRED', 'Enter your access code to continue.'));
    next();
  };
}

/** ADMIN role, plus the admin code proof for this sign-in session when the policy asks for it. */
export function requireAdmin({ policy, onDenied }) {
  return async (req, _res, next) => {
    if (req.user?.role !== 'ADMIN') {
      await onDenied?.(req);
      return next(fail(403, 'FORBIDDEN', 'You are not allowed to do that.'));
    }
    if (policy.adminRequired && !checkAdminProof({ key: policy.proofKey, proof: req.get('x-access-proof'), userId: req.user.id, sessionId: req.claims.sessionId })) {
      return next(fail(403, 'ADMIN_CODE_REQUIRED', 'Enter the admin code to continue.'));
    }
    next();
  };
}

function clean(v) { return typeof v === 'string' && v.trim() ? v.trim() : null; }
function cleanName(v) {
  if (typeof v !== 'string') return null;
  const c = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return c || null;
}
