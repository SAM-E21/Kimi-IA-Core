# Guía de instalación — Kimi IA Core

## 1. Requisitos previos
- Node.js 20 o superior.
- Cuenta y proyecto en **Supabase** (PostgreSQL + Supabase Auth).
- Clave de API de al menos un proveedor de IA (`GEMINI_API_KEY` y/o `OPENAI_API_KEY`).

## 2. Instalar dependencias
```bash
npm install
```

## 3. Configurar Supabase (Base de datos y RLS)
Abre el **SQL Editor** de tu proyecto en Supabase y ejecuta estos archivos **en este orden exacto**:

1. `supabase/schema.sql` — Crea las tablas (`profiles`, `user_roles`, `providers`, `models`, `agents`, `conversations`, `messages`, `projects`, `api_keys`, `usage_logs`, `system_settings`, `admin_audit_logs`), índices, restricciones y el trigger que asigna siempre el rol `USER` al registrarse.
2. `supabase/policies.sql` — Activa **Row Level Security (RLS)** en todas las tablas con políticas estrictas de aislamiento por usuario y función `public.is_admin`.
3. `supabase/seed.sql` — Inserta proveedores, alias de modelos lógicos, proyectos iniciales (`KimiBot`, `MathIAs`, `KimiTech Games`) y configuración base sin secretos ni datos falsos.

## 4. Configurar variables de entorno
Copia `.env.example` a `.env`:
```bash
cp .env.example .env
```
Completa las variables requeridas:
- `SUPABASE_URL`: URL del proyecto Supabase.
- `SUPABASE_ANON_KEY`: Clave pública anon/publishable.
- `SUPABASE_SERVICE_ROLE_KEY`: **Solo backend**. Jamás exponer en el navegador.
- `GEMINI_API_KEY` y/o `OPENAI_API_KEY`: Claves de proveedores de inferencia (**solo backend**).
- `API_KEY_PEPPER`: Cadena aleatoria larga recomendada para reforzar el hash HMAC-SHA256 de API Keys.

## 5. Crear el primer usuario administrador (procedimiento seguro)
1. Registra tu cuenta normal desde la pantalla `/auth` (recibirá automáticamente el rol `USER`).
2. Desde una terminal de confianza con `.env` configurado, ejecuta:
```bash
npx tsx scripts/bootstrap-admin.ts --email tu-correo@kimitech.com
```
El script actualiza `user_roles` usando `SUPABASE_SERVICE_ROLE_KEY` y deja trazabilidad en `admin_audit_logs`.

*Alternativa serverless:* Si defines `ADMIN_BOOTSTRAP_SECRET` en el servidor, puedes llamar una sola vez a `POST /api/admin/bootstrap`. El endpoint se bloquea automáticamente en cuanto existe al menos un administrador.

## 6. Ejecutar localmente
```bash
npm run dev
```
La aplicación quedará disponible en `http://localhost:3000`:
- Experiencia pública (Chat y Agentes): `/` y `/agents`
- Autenticación: `/auth`
- Panel administrativo (solo `ADMIN`): `/admin`

## 7. Ejecutar pruebas de seguridad
```bash
npm run test:security
```
