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
      serviceRoleKey: required('SUPABASE_SERVICE_ROLE_KEY')
    } : null
  };
  if (cfg.authMode === 'local' && cfg.nodeEnv === 'production') {
    throw new Error('AUTH_MODE=local is for development only. Use AUTH_MODE=supabase in production.');
  }
  if (cfg.authMode === 'local' && cfg.jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  return cfg;
}
