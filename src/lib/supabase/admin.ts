import { createClient } from "@supabase/supabase-js";

// Yalnız sunucuda: RLS'i aşan service rolü. İstemci koduna asla import edilmez.
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
