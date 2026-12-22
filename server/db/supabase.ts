import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getEnv } from '../config/env.ts';

let cachedAdmin: SupabaseClient | null = null;
let cachedAdminKey = '';

/**
 * Cliente administrativo de Supabase (usa SERVICE_ROLE_KEY solo en backend).
 * Nunca debe enviarse ni instanciarse en el navegador.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const { supabaseUrl, supabaseServiceRoleKey } = getEnv();
  if (!supabaseUrl || !supabaseServiceRoleKey) return null;

  const signature = `${supabaseUrl}::${supabaseServiceRoleKey.slice(-6)}`;
  if (!cachedAdmin || cachedAdminKey !== signature) {
    cachedAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    cachedAdminKey = signature;
  }
  return cachedAdmin;
}

export function createScopedAnonClient(): SupabaseClient | null {
  const { supabaseUrl, supabaseAnonKey } = getEnv();
  if (!supabaseUrl || !supabaseAnonKey) return null;
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
