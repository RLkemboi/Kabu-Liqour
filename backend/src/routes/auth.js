import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { h, bad, conflict, forbidden } from '../lib/errors.js';
import { normalisePhone } from '../domain/phone.js';
import { isOldEnough, ageOn } from '../domain/age.js';
import { loadStore } from '../lib/settings.js';
import { audit } from '../lib/audit.js';

const signupSchema = z.object({
  name: z.string().trim().min(2).max(60),
  phone: z.string(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  password: z.string().min(8, 'Use at least 8 characters.').max(72)
});
const loginSchema = z.object({ phone: z.string(), password: z.string().min(1).max(72) });
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'The code has 6 digits.') });

export const meView = (u) => ({
  id: u.id, name: u.name, phone: u.phone, dateOfBirth: u.dateOfBirth.toISOString().slice(0, 10),
  role: u.role, accessVerified: u.accessVerified
});

export function authRoutes({ prisma, provider, cfg, authenticate, limits = true }) {
  const r = Router();
  const limiter = (max) => limits ? rateLimit({ windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
    message: { error: { code: 'TOO_MANY_TRIES', message: 'Too many tries. Wait 15 minutes and try again.' } } }) : (_q, _s, n) => n();

  r.post('/signup', limiter(10), h(async (req, res) => {
    const body = signupSchema.parse(req.body);
    const phone = normalisePhone(body.phone);
    if (!phone) throw bad('PHONE_INVALID', 'Enter a Kenyan phone number, like 0712 345 678.');
    const age = ageOn(body.dateOfBirth);
    if (!Number.isFinite(age) || age > 120) throw bad('DOB_INVALID', 'Check your date of birth.');
    const { settings } = await loadStore(prisma);
    if (!isOldEnough(body.dateOfBirth, settings.minAge)) {
      await audit(prisma, null, 'signup.underage', 'user', null, { phoneTail: phone.slice(-3) });
      throw forbidden(`You must be ${settings.minAge} or older to use LIQA KABU.`);
    }
    if (await prisma.user.findUnique({ where: { phone } })) throw conflict('PHONE_TAKEN', 'An account with this phone number already exists. Sign in instead.');

    const { authId, passwordHash } = await provider.register({ phone, password: body.password });
    let user;
    try {
      user = await prisma.user.create({
        data: { id: authId, phone, name: body.name, dateOfBirth: new Date(body.dateOfBirth + 'T00:00:00Z'), passwordHash,
          role: cfg.adminPhones.map(normalisePhone).includes(phone) ? 'ADMIN' : 'CUSTOMER' }
      });
    } catch (e) {
      await provider.removeAuthUser(authId); // keep Supabase and our table in step
      if (e.code === 'P2002') throw conflict('PHONE_TAKEN', 'An account with this phone number already exists. Sign in instead.');
      throw e;
    }
    const session = provider.mode === 'local' ? await provider.issueToken(user.id) : await provider.signIn({ phone, password: body.password, user });
    res.status(201).json({ ...session, user: meView(user) });
  }));

  r.post('/login', limiter(20), h(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const phone = normalisePhone(body.phone);
    const user = phone ? await prisma.user.findUnique({ where: { phone } }) : null;
    const session = await provider.signIn({ phone: phone || '0', password: body.password, user });
    // In Supabase mode the auth user may exist without our profile row; treat it as not signed up.
    if (!user) throw bad('NO_PROFILE', 'Account not found. Please sign up.');
    res.json({ ...session, user: meView(user) });
  }));

  // 6-digit access code from the store (stands in for SMS verification at launch).
  r.post('/access-code', limiter(10), authenticate, h(async (req, res) => {
    const { code } = codeSchema.parse(req.body);
    const { settings } = await loadStore(prisma);
    if (!(await bcrypt.compare(code, settings.accessCodeHash))) throw bad('ACCESS_CODE_WRONG', "That code isn't right. Ask the store for the current code.");
    const user = await prisma.user.update({ where: { id: req.user.id }, data: { accessVerified: true } });
    res.json({ user: meView(user) });
  }));

  r.get('/me', authenticate, (req, res) => res.json({ user: meView(req.user) }));

  return r;
}
