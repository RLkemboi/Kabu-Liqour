import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { errorMiddleware, notFound } from './lib/errors.js';
import { authenticate as authFactory } from './lib/auth.js';
import { audit } from './lib/audit.js';
import { publicRoutes } from './routes/public.js';
import { authRoutes } from './routes/auth.js';
import { orderRoutes } from './routes/orders.js';
import { adminRoutes } from './routes/admin.js';

export function createApp({ prisma, provider, cfg, rateLimits = true }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Railway / Cloudflare
  app.use(helmet());
  app.use(cors({ origin: cfg.corsOrigins, credentials: false }));
  app.use(express.json({ limit: '50kb' }));

  const authenticate = authFactory({ provider, prisma });
  const requireAdmin = async (req, _res, next) => {
    if (req.user?.role === 'ADMIN') return next();
    // Blueprint rule: non-admin attempts get 403 and an audit entry.
    await audit(prisma, req.user?.id, 'admin.denied', 'route', null, { method: req.method, path: req.originalUrl }).catch(() => {});
    next(Object.assign(new Error(), { status: 403 }));
  };

  app.use('/api', publicRoutes({ prisma }));
  app.use('/api/auth', authRoutes({ prisma, provider, cfg, authenticate, limits: rateLimits }));
  app.use('/api/orders', authenticate, orderRoutes({ prisma }));
  app.use('/api/admin', authenticate, requireAdmin, adminRoutes({ prisma }));

  app.use((_req, _res, next) => next(notFound()));
  app.use((err, req, res, next) => {
    if (err?.status === 403 && !err.code) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You are not allowed to do that.' } });
    return errorMiddleware(err, req, res, next);
  });
  return app;
}
