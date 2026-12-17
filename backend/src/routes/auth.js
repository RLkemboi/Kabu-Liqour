// Account steps after the browser signs in with Supabase (phone + password), like Kabu Eats:
//   1. GET  /api/auth/me          -> who am I, and which step is still needed
//   2. POST /api/auth/profile     -> name + date of birth (server refuses under 18)
//   3. POST /api/auth/access-code -> shared 6-digit customer code, once per account
//   Admins: POST /api/auth/admin-code at every sign-in -> 12 h proof, sent as x-access-proof
// In AUTH_MODE=local (dev and tests) /api/auth/dev/signup and /dev/login stand in for Supabase.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { h, AppError, bad, conflict, forbidden, unauthorised } from '../lib/errors.js';
import { normalisePhone } from '../domain/phone.js';
import { isOldEnough, ageOn } from '../domain/age.js';
import { loadStore } from '../lib/settings.js';
import { audit } from '../lib/audit.js';
import { isAccessVerified } from '../lib/auth.js';
import { verifyAccessCode, issueAdminProof, checkAdminProof, createLockout } from '../lib/access-code.js';

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
});
const codeSchema = z.object({ code: z.string() });
const credSchema = z.object({ phone: z.string(), password: z.string().min(8, 'Use at least 8 characters.').max(72) });

export const meView = (u) => ({
  id: u.id, name: u.name, phone: u.phone, dateOfBirth: u.dateOfBirth.toISOString().slice(0, 10), role: u.role
});

export function authRoutes({ prisma, cfg, policy, identify, verifier, supabase, limits = true }) {
  const r = Router();
  const lockout = createLockout();
  const limiter = (max) => limits
    ? rateLimit({ windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } } })
    : (_q, _s, n) => n();
  const codeLimiter = limiter(60); // per IP, as Kabu Eats

  async function checkCode(userId, code, hash, notConfigured) {
    if (lockout.locked(userId)) throw new AppError(429, 'RATE_LIMITED', 'Too many wrong codes. Wait 15 minutes and try again.');
    if (!hash) throw new AppError(503, 'ACCESS_CODE_NOT_CONFIGURED', notConfigured);
    if (!(await verifyAccessCode(code, hash))) {
      lockout.fail(userId);
      throw bad('INVALID_ACCESS_CODE', 'That code is not right. Check it and try again.');
    }
    lockout.clear(userId);
  }

  r.get('/me', identify, (req, res) => {
    const admin = req.user?.role === 'ADMIN';
    res.json({
      user: req.user ? meView(req.user) : null,
      needs: {
        profile: !req.user,
        accessCode: Boolean(req.user) && policy.customerRequired && !isAccessVerified(req),
        adminCode: admin && policy.adminRequired && !checkAdminProof({ key: policy.proofKey, proof: req.get('x-access-proof'), userId: req.user.id, sessionId: req.claims.sessionId })
      }
    });
  });

  r.post('/profile', limiter(20), identify, h(async (req, res) => {
    if (req.user) throw conflict('PROFILE_EXISTS', 'Your profile is already set up.');
    const body = profileSchema.parse(req.body);
    const age = ageOn(body.dateOfBirth);
    if (!Number.isFinite(age) || age > 120) throw bad('DOB_INVALID', 'Check your date of birth.');
    const { settings } = await loadStore(prisma);
    if (!isOldEnough(body.dateOfBirth, settings.minAge)) {
      // Refuse, log without personal data, and remove the sign-in so the account can't be used.
      await audit(prisma, null, 'signup.underage', 'user', null, { phoneTail: req.claims.phone.slice(-3) });
      if (supabase) await supabase.deleteUser(req.claims.userId).catch((e) => console.error('Could not delete under-age account:', e?.name));
      if (cfg.authMode === 'local') await prisma.localCredential.deleteMany({ where: { id: req.claims.userId } });
      throw forbidden(`You must be ${settings.minAge} or older to use LIQA KABU.`);
    }
    try {
      const user = await prisma.user.create({
        data: {
          id: req.claims.userId, phone: req.claims.phone, name: body.name,
          dateOfBirth: new Date(body.dateOfBirth + 'T00:00:00Z'),
          role: cfg.adminPhones.map(normalisePhone).includes(req.claims.phone) ? 'ADMIN' : 'CUSTOMER'
        }
      });
      res.status(201).json({ user: meView(user) });
    } catch (e) {
      if (e.code === 'P2002') throw conflict('ACCOUNT_CONFLICT', 'An account already uses that phone number.');
      throw e;
    }
  }));

  r.post('/access-code', codeLimiter, identify, h(async (req, res) => {
    if (!req.user) throw new AppError(403, 'PROFILE_REQUIRED', 'Add your name and date of birth first.');
    const { code } = codeSchema.parse(req.body);
    await checkCode(req.user.id, code, policy.customerHash, 'Sign-in codes are not set up yet. Please try again later.');
    if (supabase) await supabase.markAccessVerified(req.user.id); // shows in the next token; app refreshes its session
    await prisma.user.update({ where: { id: req.user.id }, data: { accessVerified: true } });
    res.json({ ok: true });
  }));

  r.post('/admin-code', codeLimiter, identify, h(async (req, res) => {
    if (req.user?.role !== 'ADMIN') throw forbidden('This code is for admin accounts.');
    if (!req.claims.sessionId) throw unauthorised('Sign in again to continue.');
    const { code } = codeSchema.parse(req.body);
    await checkCode(req.user.id, code, policy.adminHash, 'Admin codes are not set up yet.');
    if (!policy.proofKey) throw new AppError(503, 'ACCESS_CODE_NOT_CONFIGURED', 'Admin codes are not set up yet.');
    await audit(prisma, req.user.id, 'admin.code', 'user', req.user.id, null);
    res.json({ proof: issueAdminProof({ key: policy.proofKey, userId: req.user.id, sessionId: req.claims.sessionId }) });
  }));

  // ---- Local stand-in for Supabase sign-up / sign-in. Never available with Supabase or in production. ----
  if (cfg.authMode === 'local' && cfg.nodeEnv !== 'production') {
    r.post('/dev/signup', limiter(20), h(async (req, res) => {
      const b = credSchema.parse(req.body);
      const phone = normalisePhone(b.phone);
      if (!phone) throw bad('PHONE_INVALID', 'Enter a Kenyan phone number, like 0712 345 678.');
      if (await prisma.localCredential.findUnique({ where: { phone } })) throw conflict('PHONE_TAKEN', 'An account with this phone number already exists. Sign in instead.');
      const cred = await prisma.localCredential.create({ data: { id: randomUUID(), phone, passwordHash: await bcrypt.hash(b.password, 12) } });
      res.status(201).json({ token: await verifier.sign({ userId: cred.id, phone }) });
    }));
    r.post('/dev/login', limiter(30), h(async (req, res) => {
      const b = credSchema.parse(req.body);
      const phone = normalisePhone(b.phone);
      const cred = phone ? await prisma.localCredential.findUnique({ where: { phone } }) : null;
      const ok = await bcrypt.compare(b.password, cred?.passwordHash || '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
      if (!cred || !ok) throw unauthorised('Wrong phone number or password.');
      res.json({ token: await verifier.sign({ userId: cred.id, phone }) });
    }));
  }

  return r;
}
