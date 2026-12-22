-- ==============================================================================
-- KIMI IA CORE — SEED DATA (seed.sql)
-- Carga inicial de proveedores, modelos lógicos, proyectos base y configuración.
-- NO incluye usuarios falsos, métricas inventadas ni API keys en texto plano.
-- ==============================================================================

-- Proveedores (las credenciales se leen únicamente desde variables de entorno del backend)
insert into public.providers (id, name, adapter_type, description, is_enabled, is_active_default, env_key_name)
values
  ('gemini', 'Google Gemini', 'gemini', 'Adaptador oficial @google/genai (Interactions API) con soporte de streaming.', true, true, 'GEMINI_API_KEY'),
  ('kimi', 'Kimi IA Cluster', 'kimi', 'Adaptador preparado para el futuro clúster de inferencia propio de KimiTech.', false, false, 'KIMI_CLUSTER_API_KEY')
on conflict (id) do nothing;

-- Modelos lógicos (los proyectos consumen api_id sin acoplarse al proveedor)
insert into public.models (
  id, api_id, provider_id, provider_model_name, name, origin, category, task_type,
  description, capabilities, context_window, is_enabled, is_public, is_default, status
)
values
  (
    'kimi-core-general', 'core/general', 'gemini', 'gemini-helium',
    'Kimi Core General', 'external', 'Conversación', 'general',
    'Perfil conversacional principal enrutado hacia el proveedor activo para asistencia diaria y redacción.',
    array['Streaming SSE', 'Markdown', 'Instrucciones de agente', 'Multiturno'],
    '128K', true, true, true, 'available'
  ),
  (
    'kimi-core-fast', 'core/fast', 'gemini', 'gemini-3.5-flash-lite',
    'Kimi Core Fast', 'external', 'Ligero', 'fast',
    'Perfil de baja latencia orientado a respuestas rápidas, bots y tareas ligeras.',
    array['Baja latencia', 'Streaming SSE', 'Clasificación'],
    '64K', true, true, false, 'available'
  ),
  (
    'kimi-core-1', 'kimi-core-1', 'kimi', 'kimi-core-1',
    'Kimi Core 1 (Propio)', 'kimitech', 'Conversación', 'general',
    'Alias reservado para el futuro modelo propio de KimiTech alojado en el clúster interno.',
    array['Infraestructura propia', 'Sin acoplamiento cliente'],
    '128K', false, false, false, 'roadmap'
  )
on conflict (id) do nothing;

-- Proyectos iniciales de KimiTech
insert into public.projects (name, slug, description, environment, default_model_id, status)
values
  ('KimiBot', 'kimibot', 'Asistente conversacional interno y soporte automatizado de KimiTech.', 'Producción', 'kimi-core-fast', 'active'),
  ('MathIAs', 'mathias', 'Tutoría adaptativa y resolución paso a paso de ejercicios matemáticos.', 'Producción', 'kimi-core-general', 'active'),
  ('KimiTech Games', 'kimitech-games', 'Herramientas narrativas y diálogos controlados para estudios internos.', 'Desarrollo', 'kimi-core-general', 'active')
on conflict (slug) do nothing;

-- Configuración global inicial (sin secretos)
insert into public.system_settings (key, value, description)
values
  ('active_provider', '"gemini"'::jsonb, 'Proveedor de inferencia activo por defecto'),
  ('default_model_id', '"kimi-core-general"'::jsonb, 'Modelo predeterminado para nuevas conversaciones'),
  ('task_routing', '{"general":"kimi-core-general","fast":"kimi-core-fast","reasoning":"kimi-core-general","code":"kimi-core-general"}'::jsonb, 'Enrutamiento de modelos por tipo de tarea'),
  ('public_registration_enabled', 'true'::jsonb, 'Permite registro de nuevos usuarios con rol USER'),
  ('default_rate_limit_per_min', '60'::jsonb, 'Límite base por minuto para nuevas API Keys')
on conflict (key) do nothing;
