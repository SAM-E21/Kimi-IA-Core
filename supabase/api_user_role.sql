-- ==============================================================================
-- KIMI IA CORE — OPCIONAL: AGREGAR ROL 'API_USER' AL ENUM app_role
-- (El sistema también funciona sin ejecutar esto usando system_settings.)
-- ==============================================================================

alter type public.app_role add value if not exists 'API_USER';
