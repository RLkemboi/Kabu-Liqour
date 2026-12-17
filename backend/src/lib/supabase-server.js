// Server-side Supabase calls (service-role key). Same as Kabu Eats supabase-server.js, trimmed to what LIQA uses.
// The service-role key must never reach a browser or a log.
import { createClient } from '@supabase/supabase-js';

const OPTIONS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export function createSupabaseServer({ url, serviceRoleKey }) {
  const admin = createClient(url, serviceRoleKey, OPTIONS);
  return {
    // Marks the account as having entered the access code. app_metadata can only be written with the
    // service-role key, never by the user, and it appears in the user's next access token.
    async markAccessVerified(id) {
      const { error } = await admin.auth.admin.updateUserById(id, { app_metadata: { access_code_ok: true } });
      if (error) throw error;
    },
    async deleteUser(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
    }
  };
}
