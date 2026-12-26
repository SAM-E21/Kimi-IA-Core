import { Router } from 'express';
import { requireAdmin, requireAuth } from '../auth/middleware.ts';
import { getEnv, getServiceStatus } from '../config/env.ts';
import { loadSiteContent, saveSiteContent } from '../config/siteContent.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { listAdaptersStatus } from '../providers/registry.ts';
import { recordAdminAudit } from '../security/auditLogger.ts';
import { generateSecureApiKey, timingSafeEqualSecret } from '../security/crypto.ts';
import {
  apiKeyCreateSchema,
  apiUserGrantUpdateSchema,
  bootstrapAdminSchema,
  modelUpdateSchema,
  projectCreateSchema,
  providerUpdateSchema,
  roleUpdateSchema,
  siteContentUpdateSchema,
  systemSettingUpdateSchema,
} from '../security/validators.ts';
import {
  defaultApiUserGrant,
  getOwnerUsageWindow,
  loadApiUserGrants,
  saveApiUserGrant,
} from '../security/apiAccess.ts';

import { adminChatRouter } from './adminChat.ts';

export const adminRouter = Router();

/**
 * Inicialización segura del PRIMER administrador desde un entorno de confianza.
 * Exige `ADMIN_BOOTSTRAP_SECRET` en `process.env` y se bloquea automáticamente
 * si ya existe al menos un usuario con rol ADMIN.
 */
adminRouter.post('/bootstrap', async (req, res) => {
  const supabase = getSupabaseAdmin();
  const { adminBootstrapSecret } = getEnv();

  if (!supabase || !adminBootstrapSecret) {
    res.status(403).json({
      error: {
        code: 'bootstrap_disabled',
        message: 'La inicialización por API no está habilitada. Usa scripts/bootstrap-admin.ts.',
      },
    });
    return;
  }

  const parsed = bootstrapAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: 'Datos de inicialización inválidos.' } });
    return;
  }

  if (!timingSafeEqualSecret(parsed.data.bootstrapSecret, adminBootstrapSecret)) {
    res.status(403).json({ error: { code: 'forbidden', message: 'Secreto de inicialización inválido.' } });
    return;
  }

  const { count } = await supabase
    .from('user_roles')
    .select('user_id', { count: 'exact', head: true })
    .eq('role', 'ADMIN');

  if ((count ?? 0) > 0) {
    res.status(409).json({
      error: {
        code: 'already_bootstrapped',
        message: 'Ya existe un administrador activo. Este endpoint está bloqueado.',
      },
    });
    return;
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email')
    .eq('email', parsed.data.email.toLowerCase())
    .maybeSingle();

  if (!profile) {
    res.status(404).json({
      error: { code: 'user_not_found', message: 'Registra primero este correo en Supabase Auth.' },
    });
    return;
  }

  await supabase.from('user_roles').upsert({
    user_id: profile.id,
    role: 'ADMIN',
    assigned_at: new Date().toISOString(),
  });

  await recordAdminAudit({
    actorUserId: null,
    actorEmail: 'api-bootstrap',
    action: 'bootstrap_admin',
    targetType: 'user_roles',
    targetId: profile.id,
    metadata: { email: profile.email },
  });

  res.json({ ok: true, email: profile.email, role: 'ADMIN' });
});

// Todas las rutas siguientes exigen sesión Supabase válida + rol ADMIN en PostgreSQL
adminRouter.use(requireAuth, requireAdmin);
adminRouter.use(adminChatRouter);

adminRouter.get('/overview', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;

  const [
    usersRes,
    conversationsRes,
    agentsRes,
    apiKeysRes,
    projectsRes,
    usageRes,
  ] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('conversations').select('id', { count: 'exact', head: true }),
    supabase.from('agents').select('id', { count: 'exact', head: true }),
    supabase.from('api_keys').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase.from('projects').select('id', { count: 'exact', head: true }),
    supabase
      .from('usage_logs')
      .select('source, provider_id, model_id, project_id, endpoint, status_code, latency_ms, total_tokens, created_at')
      .order('created_at', { ascending: false })
      .limit(500),
  ]);

  const logs = usageRes.data ?? [];
  const totalTokens = logs.reduce((acc, row) => acc + Number(row.total_tokens || 0), 0);
  const errorCount = logs.filter((row) => Number(row.status_code) >= 400).length;
  const avgLatencyMs =
    logs.length > 0
      ? Math.round(logs.reduce((acc, row) => acc + Number(row.latency_ms || 0), 0) / logs.length)
      : 0;

  const byProvider = new Map<string, { requests: number; tokens: number; latencySum: number; errors: number }>();
  const byModel = new Map<string, { requests: number; tokens: number; latencySum: number; errors: number }>();
  const byProject = new Map<string, { requests: number; tokens: number; latencySum: number; errors: number }>();
  const byEndpoint = new Map<string, { requests: number; tokens: number; latencySum: number; errors: number }>();
  const bySource = new Map<string, { requests: number; tokens: number }>();
  const byDay = new Map<string, { date: string; requests: number; tokens: number; errors: number }>();

  for (const log of logs) {
    const tokens = Number(log.total_tokens || 0);
    const lat = Number(log.latency_ms || 0);
    const isErr = Number(log.status_code) >= 400 ? 1 : 0;

    const prov = byProvider.get(log.provider_id) ?? { requests: 0, tokens: 0, latencySum: 0, errors: 0 };
    prov.requests += 1;
    prov.tokens += tokens;
    prov.latencySum += lat;
    prov.errors += isErr;
    byProvider.set(log.provider_id, prov);

    const mod = byModel.get(log.model_id) ?? { requests: 0, tokens: 0, latencySum: 0, errors: 0 };
    mod.requests += 1;
    mod.tokens += tokens;
    mod.latencySum += lat;
    mod.errors += isErr;
    byModel.set(log.model_id, mod);

    const src = bySource.get(log.source) ?? { requests: 0, tokens: 0 };
    src.requests += 1;
    src.tokens += tokens;
    bySource.set(log.source, src);

    const epName = log.endpoint || 'unknown';
    const ep = byEndpoint.get(epName) ?? { requests: 0, tokens: 0, latencySum: 0, errors: 0 };
    ep.requests += 1;
    ep.tokens += tokens;
    ep.latencySum += lat;
    ep.errors += isErr;
    byEndpoint.set(epName, ep);

    if (log.project_id) {
      const proj = byProject.get(log.project_id) ?? { requests: 0, tokens: 0, latencySum: 0, errors: 0 };
      proj.requests += 1;
      proj.tokens += tokens;
      proj.latencySum += lat;
      proj.errors += isErr;
      byProject.set(log.project_id, proj);
    }

    const dayKey = (log.created_at || '').slice(0, 10);
    if (dayKey) {
      const day = byDay.get(dayKey) ?? { date: dayKey, requests: 0, tokens: 0, errors: 0 };
      day.requests += 1;
      day.tokens += tokens;
      day.errors += isErr;
      byDay.set(dayKey, day);
    }
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const activeUsersSet = new Set(
    logs.filter((l) => l.created_at >= thirtyDaysAgo).map((l) => l.project_id || l.source),
  );

  const successRate =
    logs.length > 0 ? Math.round(((logs.length - errorCount) / logs.length) * 1000) / 10 : 100;

  res.json({
    metrics: {
      registeredUsers: usersRes.count ?? 0,
      activeUsersEstimate: activeUsersSet.size,
      conversations: conversationsRes.count ?? 0,
      agentsCreated: agentsRes.count ?? 0,
      activeApiKeys: apiKeysRes.count ?? 0,
      projects: projectsRes.count ?? 0,
      apiRequests: logs.length,
      totalTokens,
      avgLatencyMs,
      errors: errorCount,
      successRate,
    },
    breakdown: {
      byProvider: Array.from(byProvider.entries()).map(([id, v]) => ({
        id,
        requests: v.requests,
        tokens: v.tokens,
        avgLatencyMs: Math.round(v.latencySum / v.requests),
        errors: v.errors,
      })),
      byModel: Array.from(byModel.entries()).map(([id, v]) => ({
        id,
        requests: v.requests,
        tokens: v.tokens,
        avgLatencyMs: Math.round(v.latencySum / v.requests),
        errors: v.errors,
      })),
      byProject: Array.from(byProject.entries()).map(([id, v]) => ({
        id,
        requests: v.requests,
        tokens: v.tokens,
        avgLatencyMs: Math.round(v.latencySum / v.requests),
        errors: v.errors,
      })),
      bySource: Array.from(bySource.entries()).map(([id, v]) => ({ id, ...v })),
      byEndpoint: Array.from(byEndpoint.entries()).map(([id, v]) => ({
        id,
        requests: v.requests,
        tokens: v.tokens,
        avgLatencyMs: Math.round(v.latencySum / v.requests),
        errors: v.errors,
      })),
      timeline: Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date)),
    },
    services: getServiceStatus(),
  });
});

// --- Proveedores ---
adminRouter.get('/providers', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase.from('providers').select('*').order('id');
  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar proveedores.' } });
    return;
  }

  const statusMap = new Map(listAdaptersStatus().map((s) => [s.id, s.configured]));
  res.json({
    providers: (data ?? []).map((p) => ({
      ...p,
      env_configured: statusMap.get(p.adapter_type) ?? false,
    })),
  });
});

adminRouter.patch('/providers/:id', async (req, res) => {
  const parsed = providerUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: 'Datos inválidos.' } });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  if (parsed.data.is_active_default) {
    await supabase.from('providers').update({ is_active_default: false }).neq('id', req.params.id);
  }

  const { data, error } = await supabase
    .from('providers')
    .update({ ...parsed.data, last_checked_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .select('*')
    .maybeSingle();

  if (error || !data) {
    res.status(404).json({ error: { code: 'not_found', message: 'Proveedor no encontrado.' } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'update_provider',
    targetType: 'providers',
    targetId: req.params.id,
    metadata: parsed.data,
  });

  res.json({ provider: data });
});

// --- Modelos ---
adminRouter.get('/models', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase.from('models').select('*').order('is_default', { ascending: false });
  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar modelos.' } });
    return;
  }
  res.json({ models: data ?? [] });
});

adminRouter.patch('/models/:id', async (req, res) => {
  const parsed = modelUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: 'Datos inválidos.' } });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  if (parsed.data.is_default) {
    await supabase.from('models').update({ is_default: false }).neq('id', req.params.id);
  }

  const { data, error } = await supabase
    .from('models')
    .update(parsed.data)
    .eq('id', req.params.id)
    .select('*')
    .maybeSingle();

  if (error || !data) {
    res.status(404).json({ error: { code: 'not_found', message: 'Modelo no encontrado.' } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'update_model',
    targetType: 'models',
    targetId: req.params.id,
    metadata: parsed.data,
  });

  res.json({ model: data });
});

// --- Proyectos ---
adminRouter.get('/projects', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar proyectos.' } });
    return;
  }
  res.json({ projects: data ?? [] });
});

adminRouter.post('/projects', async (req, res) => {
  const parsed = projectCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('projects')
    .insert({
      ...parsed.data,
      default_model_id: parsed.data.default_model_id || null,
      created_by: req.auth!.userId,
    })
    .select('*')
    .single();

  if (error) {
    res.status(400).json({ error: { code: 'create_failed', message: error.message } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'create_project',
    targetType: 'projects',
    targetId: data.id,
    metadata: { name: data.name, slug: data.slug },
  });

  res.status(201).json({ project: data });
});

// --- API Keys (generación criptográfica + almacenamiento solo por hash) ---
adminRouter.get('/api-keys', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('api_keys')
    .select('id, name, key_prefix, project_id, permissions, rate_limit_per_min, status, created_at, last_used_at, revoked_at')
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar API Keys.' } });
    return;
  }
  res.json({ apiKeys: data ?? [] });
});

adminRouter.post('/api-keys', async (req, res) => {
  const parsed = apiKeyCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' } });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data: project } = await supabase
    .from('projects')
    .select('id, environment')
    .eq('id', parsed.data.project_id)
    .maybeSingle();

  if (!project) {
    res.status(404).json({ error: { code: 'not_found', message: 'Proyecto no encontrado.' } });
    return;
  }

  const generated = generateSecureApiKey(project.environment);
  const { data, error } = await supabase
    .from('api_keys')
    .insert({
      name: parsed.data.name,
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      project_id: project.id,
      permissions: parsed.data.permissions,
      rate_limit_per_min: parsed.data.rate_limit_per_min,
      created_by: req.auth!.userId,
    })
    .select('id, name, key_prefix, project_id, permissions, rate_limit_per_min, status, created_at, last_used_at')
    .single();

  if (error || !data) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo generar la API Key.' } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'create_api_key',
    targetType: 'api_keys',
    targetId: data.id,
    metadata: { name: data.name, prefix: data.key_prefix, projectId: project.id },
  });

  res.status(201).json({
    apiKey: data,
    secretOnce: generated.rawKey,
  });
});

adminRouter.post('/api-keys/:id/revoke', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('api_keys')
    .update({ status: 'revoked', revoked_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .select('id, name, key_prefix, status, revoked_at')
    .maybeSingle();

  if (error || !data) {
    res.status(404).json({ error: { code: 'not_found', message: 'API Key no encontrada.' } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'revoke_api_key',
    targetType: 'api_keys',
    targetId: data.id,
    metadata: { prefix: data.key_prefix },
  });

  res.json({ apiKey: data });
});

// --- Usuarios y roles ---
adminRouter.get('/users', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const [profilesRes, rolesRes, grants] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, display_name, is_active, created_at, updated_at')
      .order('created_at', { ascending: false }),
    supabase.from('user_roles').select('user_id, role, assigned_at'),
    loadApiUserGrants(),
  ]);

  if (profilesRes.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar usuarios.' } });
    return;
  }

  const roleMap = new Map((rolesRes.data ?? []).map((r) => [r.user_id, r]));
  const users = (profilesRes.data ?? []).map((p) => {
    const rawRole = String(roleMap.get(p.id)?.role ?? 'USER').toUpperCase();
    const grant = grants[p.id] ?? null;
    const effectiveRole =
      rawRole === 'ADMIN'
        ? 'ADMIN'
        : rawRole === 'API_USER' || grant?.enabled === true
          ? 'API_USER'
          : 'USER';
    return {
      ...p,
      role: effectiveRole,
      role_assigned_at: roleMap.get(p.id)?.assigned_at ?? grant?.updatedAt ?? null,
      api_access: grant,
    };
  });

  res.json({ users });
});

adminRouter.patch('/users/:id/role', async (req, res) => {
  const parsed = roleUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: 'Rol inválido.' } });
    return;
  }

  if (req.params.id === req.auth!.userId && parsed.data.role !== 'ADMIN') {
    res.status(400).json({
      error: {
        code: 'self_demotion_blocked',
        message: 'No puedes quitarte el rol ADMIN a tu propia cuenta.',
      },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const targetUserId = req.params.id;
  const targetRole = parsed.data.role;
  const now = new Date().toISOString();

  // Intentar guardar en user_roles (si PostgreSQL aún no incluye API_USER en el enum, guardamos USER en BD + grant en system_settings)
  const dbRoleToStore = targetRole === 'ADMIN' ? 'ADMIN' : targetRole === 'API_USER' ? 'API_USER' : 'USER';
  let { error } = await supabase.from('user_roles').upsert({
    user_id: targetUserId,
    role: dbRoleToStore,
    assigned_by: req.auth!.userId,
    assigned_at: now,
  });

  if (error && targetRole === 'API_USER') {
    const fallbackRes = await supabase.from('user_roles').upsert({
      user_id: targetUserId,
      role: 'USER',
      assigned_by: req.auth!.userId,
      assigned_at: now,
    });
    error = fallbackRes.error;
  }

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar el rol.' } });
    return;
  }

  // Sincronizar grant del Portal API
  const existingGrants = await loadApiUserGrants();
  const prevGrant = existingGrants[targetUserId];
  if (targetRole === 'API_USER') {
    await saveApiUserGrant(
      targetUserId,
      { ...(prevGrant ?? defaultApiUserGrant(targetUserId, true)), enabled: true },
      req.auth!.userId,
    );
  } else if (prevGrant) {
    await saveApiUserGrant(
      targetUserId,
      { ...prevGrant, enabled: false },
      req.auth!.userId,
    );
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'update_user_role',
    targetType: 'user_roles',
    targetId: targetUserId,
    metadata: { role: targetRole },
  });

  res.json({ ok: true, userId: targetUserId, role: targetRole });
});

// --- Gestión detallada de Usuarios API y sus límites/gastos ---
adminRouter.get('/api-users', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const [profilesRes, rolesRes, grants, modelsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, display_name, is_active, created_at')
      .order('created_at', { ascending: false }),
    supabase.from('user_roles').select('user_id, role'),
    loadApiUserGrants(),
    supabase
      .from('models')
      .select('id, api_id, name, status')
      .eq('is_enabled', true)
      .eq('is_public', true),
  ]);

  if (profilesRes.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar usuarios API.' } });
    return;
  }

  const roleMap = new Map((rolesRes.data ?? []).map((r) => [r.user_id, String(r.role).toUpperCase()]));
  const profiles = profilesRes.data ?? [];

  const rows = await Promise.all(
    profiles.map(async (p) => {
      const rawRole = roleMap.get(p.id) ?? 'USER';
      const grant = grants[p.id] ?? defaultApiUserGrant(p.id, false);
      const effectiveRole =
        rawRole === 'ADMIN'
          ? 'ADMIN'
          : rawRole === 'API_USER' || grant.enabled
            ? 'API_USER'
            : 'USER';
      const usage =
        effectiveRole === 'API_USER' || effectiveRole === 'ADMIN' || grants[p.id]
          ? await getOwnerUsageWindow(p.id)
          : {
              todayRequests: 0,
              monthRequests: 0,
              monthTokens: 0,
              monthPromptTokens: 0,
              monthCompletionTokens: 0,
              monthCostUsd: 0,
              activeKeysCount: 0,
              projectsCount: 0,
            };
      return {
        ...p,
        role: effectiveRole,
        grant: {
          ...grant,
          enabled: effectiveRole === 'API_USER',
        },
        usage,
      };
    }),
  );

  let models = (modelsRes.data ?? []).filter((m) => m.status !== 'roadmap');
  if (models.length === 0) {
    models = [
      { id: 'kimi-core-general', api_id: 'core/general', name: 'Kimi Core General', status: 'available' },
      { id: 'kimi-core-fast', api_id: 'core/fast', name: 'Kimi Core Fast', status: 'available' },
    ];
  }

  res.json({ apiUsers: rows, availableModels: models });
});

adminRouter.put('/users/:id/api-access', async (req, res) => {
  const parsed = apiUserGrantUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Límites inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const targetUserId = req.params.id;
  const { data: targetProfile } = await supabase
    .from('profiles')
    .select('id, email')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!targetProfile) {
    res.status(404).json({ error: { code: 'not_found', message: 'Usuario no encontrado.' } });
    return;
  }

  const saved = await saveApiUserGrant(
    targetUserId,
    {
      userId: targetUserId,
      ...parsed.data,
      updatedBy: req.auth!.userId,
      updatedAt: new Date().toISOString(),
    },
    req.auth!.userId,
  );

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: parsed.data.enabled ? 'update_api_access_limits' : 'revoke_api_access',
    targetType: 'api_user_access',
    targetId: targetUserId,
    metadata: {
      email: targetProfile.email,
      enabled: saved.enabled,
      isSuspended: saved.isSuspended,
      maxKeys: saved.maxKeys,
      dailyRequestLimit: saved.dailyRequestLimit,
      monthlyTokenLimit: saved.monthlyTokenLimit,
      monthlyBudgetUsd: saved.monthlyBudgetUsd,
    },
  });

  res.json({ ok: true, grant: saved });
});

// --- Logs y auditoría ---
adminRouter.get('/logs', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('usage_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar logs.' } });
    return;
  }
  res.json({ logs: data ?? [] });
});

adminRouter.get('/audit-logs', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('admin_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar auditoría.' } });
    return;
  }
  res.json({ auditLogs: data ?? [] });
});

// --- Configuración global ---
adminRouter.get('/settings', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase.from('system_settings').select('*').order('key');
  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar configuración.' } });
    return;
  }
  res.json({ settings: data ?? [], envStatus: getServiceStatus() });
});

adminRouter.put('/settings', async (req, res) => {
  const parsed = systemSettingUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'invalid_request', message: 'Clave de configuración inválida.' } });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('system_settings')
    .upsert({
      key: parsed.data.key,
      value: parsed.data.value,
      updated_by: req.auth!.userId,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo guardar la configuración.' } });
    return;
  }

  await recordAdminAudit({
    actorUserId: req.auth!.userId,
    actorEmail: req.auth!.email,
    action: 'update_setting',
    targetType: 'system_settings',
    targetId: parsed.data.key,
    metadata: { value: parsed.data.value },
  });

  res.json({ setting: data });
});

// --- Actividad global combinada (usage + auditoría + registros) ---
adminRouter.get('/activity', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const [usageRes, auditRes, convsRes, agentsRes] = await Promise.all([
    supabase
      .from('usage_logs')
      .select('id, source, provider_id, model_id, endpoint, status_code, latency_ms, total_tokens, error_message, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('admin_audit_logs')
      .select('id, actor_email, action, target_type, target_id, created_at')
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('conversations')
      .select('id, title, model_id, created_at')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('agents')
      .select('id, name, communication_style, created_at')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const events: Array<{
    id: string;
    category: 'api' | 'chat' | 'admin' | 'agent';
    title: string;
    detail: string;
    status: 'ok' | 'error' | 'info';
    created_at: string;
  }> = [];

  for (const l of usageRes.data ?? []) {
    const isErr = Number(l.status_code) >= 400;
    events.push({
      id: `u-${l.id}`,
      category: l.source === 'api_v1' ? 'api' : 'chat',
      title: `${l.endpoint} · ${l.model_id}`,
      detail: isErr
        ? `HTTP ${l.status_code} · ${l.error_message || 'Error de proveedor'}`
        : `HTTP ${l.status_code} · ${l.latency_ms} ms · ${l.total_tokens} tok`,
      status: isErr ? 'error' : 'ok',
      created_at: l.created_at,
    });
  }
  for (const a of auditRes.data ?? []) {
    events.push({
      id: `a-${a.id}`,
      category: 'admin',
      title: `Admin: ${a.action}`,
      detail: `${a.actor_email ?? 'sistema'} sobre ${a.target_type}${a.target_id ? ` (${a.target_id.slice(0, 8)})` : ''}`,
      status: 'info',
      created_at: a.created_at,
    });
  }
  for (const c of convsRes.data ?? []) {
    events.push({
      id: `c-${c.id}`,
      category: 'chat',
      title: `Nueva conversación`,
      detail: `${c.title}${c.model_id ? ` · ${c.model_id}` : ''}`,
      status: 'info',
      created_at: c.created_at,
    });
  }
  for (const ag of agentsRes.data ?? []) {
    events.push({
      id: `ag-${ag.id}`,
      category: 'agent',
      title: `Agente creado: ${ag.name}`,
      detail: `Estilo ${ag.communication_style}`,
      status: 'info',
      created_at: ag.created_at,
    });
  }

  events.sort((a, b) => b.created_at.localeCompare(a.created_at));
  res.json({ events: events.slice(0, 80) });
});

// --- Cuentas enriquecidas con uso por usuario ---
adminRouter.get('/accounts', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const [profilesRes, rolesRes, convsRes, agentsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, display_name, preferred_model_id, response_style, is_active, created_at, updated_at')
      .order('created_at', { ascending: false }),
    supabase.from('user_roles').select('user_id, role, assigned_at'),
    supabase.from('conversations').select('user_id'),
    supabase.from('agents').select('user_id'),
  ]);

  if (profilesRes.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar cuentas.' } });
    return;
  }

  const roleMap = new Map((rolesRes.data ?? []).map((r) => [r.user_id, r]));
  const convCounts = new Map<string, number>();
  const agentCounts = new Map<string, number>();
  for (const c of convsRes.data ?? []) convCounts.set(c.user_id, (convCounts.get(c.user_id) ?? 0) + 1);
  for (const a of agentsRes.data ?? []) agentCounts.set(a.user_id, (agentCounts.get(a.user_id) ?? 0) + 1);

  const accounts = (profilesRes.data ?? []).map((p) => ({
    ...p,
    role: roleMap.get(p.id)?.role ?? 'USER',
    conversations_count: convCounts.get(p.id) ?? 0,
    agents_count: agentCounts.get(p.id) ?? 0,
  }));

  res.json({ accounts });
});

// --- Postura de seguridad real ---
adminRouter.get('/security-summary', async (_req, res) => {
  const supabase = getSupabaseAdmin()!;
  const status = getServiceStatus();
  const [adminsRes, activeKeysRes, revokedKeysRes, errorLogsRes, auditRes] = await Promise.all([
    supabase.from('user_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'ADMIN'),
    supabase.from('api_keys').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase.from('api_keys').select('id', { count: 'exact', head: true }).eq('status', 'revoked'),
    supabase
      .from('usage_logs')
      .select('id', { count: 'exact', head: true })
      .gte('status_code', 400),
    supabase.from('admin_audit_logs').select('id', { count: 'exact', head: true }),
  ]);

  res.json({
    summary: {
      adminCount: adminsRes.count ?? 0,
      activeApiKeys: activeKeysRes.count ?? 0,
      revokedApiKeys: revokedKeysRes.count ?? 0,
      failedRequests: errorLogsRes.count ?? 0,
      auditEvents: auditRes.count ?? 0,
      envChecks: {
        supabaseConfigured: status.supabaseConfigured,
        geminiConfigured: status.geminiConfigured,
        kimiClusterConfigured: status.kimiClusterConfigured,
        bootstrapSecretConfigured: status.bootstrapSecretConfigured,
        corsRestricted: getEnv().corsAllowedOrigins.length > 0,
        apiKeyPepperSet: Boolean(getEnv().apiKeyPepper),
      },
    },
  });
});

// --- CMS: Contenido editable del sitio público (Sobre nosotros, familias, blog y términos) ---
adminRouter.get('/site-content', async (_req, res) => {
  try {
    const content = await loadSiteContent();
    res.json({ content });
  } catch {
    res.status(500).json({
      error: { code: 'db_error', message: 'Error al cargar el contenido del sitio.' },
    });
  }
});

adminRouter.put('/site-content', async (req, res) => {
  const parsed = siteContentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'invalid_request',
        message: parsed.error.issues[0]?.message ?? 'Datos del sitio inválidos.',
      },
    });
    return;
  }

  try {
    const saved = await saveSiteContent(parsed.data, req.auth!.userId);
    await recordAdminAudit({
      actorUserId: req.auth!.userId,
      actorEmail: req.auth!.email,
      action: 'site_content.update',
      targetType: 'system_settings',
      targetId: 'site_content_v1',
      metadata: {
        familiesCount: saved.families.length,
        postsCount: saved.posts.length,
        publishedPostsCount: saved.posts.filter((p) => p.published).length,
      },
    });
    res.json({ content: saved });
  } catch {
    res.status(500).json({
      error: { code: 'db_error', message: 'No se pudo guardar el contenido del sitio.' },
    });
  }
});
