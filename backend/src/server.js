import { loadConfig } from './lib/config.js';
import { prisma } from './lib/db.js';
import { createAuthProvider } from './lib/auth.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const app = createApp({ prisma, provider: createAuthProvider(cfg), cfg });
const server = app.listen(cfg.port, () => console.log(`LIQA KABU API on :${cfg.port} (auth: ${cfg.authMode})`));

const stop = async () => { server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
