// Reads settings from environment variables once at start. Secrets live only in .env / host settings.
const env = process.env;

function required(name) {
  const v = env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export function loadConfig() {
  const authMode = env.AUTH_MODE || 'local';
  if (!['local', 'supabase'].includes(authMode)) throw new Error('AUTH_MODE must be local or supabase');
  const cfg = {
    port: Number(env.PORT || 8787),
    nodeEnv: env.NODE_ENV || 'development',
    corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    authMode,
    adminPhones: (env.ADMIN_PHONES || '').split(',').map((s) => s.trim()).filter(Boolean),
    jwtSecret: authMode === 'local' ? required('JWT_SECRET') : null,
    supabase: authMode === 'supabase' ? {
      url: required('SUPABASE_URL').replace(/\/$/, ''),
      anonKey: required('SUPABASE_ANON_KEY'),
      serviceRoleKey: required('SUPABASE_SERVICE_ROLE_KEY'),
      jwtSecret: env.SUPABASE_JWT_SECRET || null // only for older projects with HS256 tokens
    } : null
  };
  if (cfg.authMode === 'local' && cfg.nodeEnv === 'production' && cfg.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  return cfg;
}
