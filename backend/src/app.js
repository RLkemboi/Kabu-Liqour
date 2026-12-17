import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { errorMiddleware, notFound } from './lib/errors.js';
import { identify, requireCustomer, requireAdmin, supabaseVerifier, localVerifier } from './lib/auth.js';
import { accessPolicy } from './lib/access-code.js';
import { createSupabaseServer } from './lib/supabase-server.js';
import { audit } from './lib/audit.js';
import { publicRoutes } from './routes/public.js';
import { authRoutes } from './routes/auth.js';
import { orderRoutes } from './routes/orders.js';
import { adminRoutes } from './routes/admin.js';

// deps can override verifier / supabase / policy (tests do).
export function createApp({ prisma, cfg, env = process.env, rateLimits = true, ...deps }) {
  const supa = cfg.authMode === 'supabase';
  const verifier = deps.verifier ?? (supa ? supabaseVerifier(cfg.supabase) : localVerifier({ secret: cfg.jwtSecret }));
  const supabase = deps.supabase ?? (supa ? createSupabaseServer(cfg.supabase) : null);
  const policy = deps.policy ?? accessPolicy({ env, proofSecret: supa ? cfg.supabase.serviceRoleKey : cfg.jwtSecret });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Railway / Cloudflare
  app.use(helmet());
  app.use(cors({ origin: cfg.corsOrigins, allowedHeaders: ['Content-Type', 'Authorization', 'x-access-proof'] }));
  app.use(express.json({ limit: '50kb' }));

  const who = identify({ verifier, prisma });
  // Blueprint rule: non-admin attempts on admin routes get 403 and an audit entry.
  const onDenied = (req) => audit(prisma, req.user?.id, 'admin.denied', 'route', null, { method: req.method, path: req.originalUrl }).catch(() => {});

  app.use('/api', publicRoutes({ prisma }));
  app.use('/api/auth', authRoutes({ prisma, cfg, policy, identify: who, verifier, supabase, limits: rateLimits }));
  app.use('/api/orders', who, requireCustomer({ policy }), orderRoutes({ prisma }));
  app.use('/api/admin', who, requireAdmin({ policy, onDenied }), adminRoutes({ prisma }));

  app.use((_req, _res, next) => next(notFound()));
  app.use(errorMiddleware);
  return app;
}
