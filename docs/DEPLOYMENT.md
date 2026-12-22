# Guía de despliegue — Kimi IA Core

## Arquitectura recomendada
- **Frontend**: SPA React + Vite compilada con `npm run build` (`dist/`).
- **Backend**: Express + TypeScript (`server.ts`) compatible con contenedores Cloud Run, Railway, Fly.io o funciones serverless.
- **Base de datos y Auth**: Supabase administrado (PostgreSQL + RLS).

## Checklist previo a producción
1. Ejecuta `supabase/schema.sql`, `supabase/policies.sql` y `supabase/seed.sql` en el proyecto Supabase de producción.
2. Verifica en Supabase Auth las URLs permitidas de redirección (`Site URL` y `Redirect URLs`) apuntando a tu dominio HTTPS.
3. Configura **todas las variables secretas** en el panel de secretos del proveedor de hosting:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)
   - `GEMINI_API_KEY` / `OPENAI_API_KEY` (solo servidor)
   - `API_KEY_PEPPER` (secreto aleatorio único por entorno)
   - `CORS_ALLOWED_ORIGINS` (lista exacta de dominios HTTPS permitidos)
4. Asegúrate de **no** dejar definido `ADMIN_BOOTSTRAP_SECRET` una vez creado el primer administrador.
5. Activa confirmación de correo electrónico en Supabase Auth para evitar registros automatizados.

## Cómo sustituir proveedores por modelos propios de KimiTech
1. Despliega el servicio de inferencia propio exponiendo `POST /v1/chat/completions`.
2. Define `KIMI_CLUSTER_URL` y `KIMI_CLUSTER_API_KEY` en el backend.
3. Desde `/admin` -> **Providers / Models**, habilita el proveedor `kimi` y cambia el mapeo del alias lógico (`core/general`, `kimi-core-1`).
4. Las aplicaciones cliente (`KimiBot`, `MathIAs`, `KimiTech Games`) continuarán funcionando sin cambios de código.
