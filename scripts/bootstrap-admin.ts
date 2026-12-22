import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

/**
 * SCRIPT DE INICIALIZACIÓN SEGURA DEL PRIMER ADMINISTRADOR
 * Ejecutar EXCLUSIVAMENTE desde un entorno de confianza (terminal local/servidor):
 *
 *   npx tsx scripts/bootstrap-admin.ts --email admin@kimitech.com
 *
 * Requisitos:
 *   1. El usuario ya debe haberse registrado mediante Supabase Auth.
 *   2. Deben estar definidas SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env.
 */

function parseEmailArg(): string | null {
  const idx = process.argv.indexOf('--email');
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim().toLowerCase();
  }
  return null;
}

async function main() {
  const email = parseEmailArg();
  if (!email || !email.includes('@')) {
    console.error('Uso: npx tsx scripts/bootstrap-admin.ts --email usuario@dominio.com');
    process.exit(1);
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en las variables de entorno.');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, display_name')
    .eq('email', email)
    .maybeSingle();

  if (profileError || !profile) {
    console.error(
      profileError?.message ??
        `No se encontró un perfil con el correo "${email}". Registra primero el usuario en Supabase Auth.`,
    );
    process.exit(1);
  }

  const { error: roleError } = await supabase.from('user_roles').upsert(
    {
      user_id: profile.id,
      role: 'ADMIN',
      assigned_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );

  if (roleError) {
    console.error('Error asignando rol ADMIN:', roleError.message);
    process.exit(1);
  }

  await supabase.from('admin_audit_logs').insert({
    actor_user_id: null,
    actor_email: 'cli-bootstrap',
    action: 'bootstrap_admin',
    target_type: 'user_roles',
    target_id: profile.id,
    metadata: { email: profile.email },
  });

  console.log(`Listo: ${profile.email} (${profile.id}) ahora tiene el rol ADMIN.`);
}

main().catch((err) => {
  console.error('Fallo inesperado:', err);
  process.exit(1);
});
