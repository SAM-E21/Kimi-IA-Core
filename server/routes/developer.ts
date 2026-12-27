import { Router } from 'express';
import { requireApiPortalAccess, requireAuth } from '../auth/middleware.ts';
import { estimateUsageCostUsd, listPricingTable } from '../config/pricing.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';
import {
  ALL_DEVELOPER_SCOPES,
  defaultApiUserGrant,
  getOwnerUsageWindow,
  type ApiUserGrant,
} from '../security/apiAccess.ts';
import { generateSecureApiKey } from '../security/crypto.ts';
import { listEnabledCustomModels } from '../security/customProviders.ts';
import {
  developerApiKeyCreateSchema,
  developerProjectCreateSchema,
} from '../security/validators.ts';

export const developerRouter = Router();

developerRouter.use(requireAuth, requireApiPortalAccess);

function buildEffectiveLimits(userId: string, role: string, grant: ApiUserGrant | null): ApiUserGrant {
  if (role === 'ADMIN') {
    return {
      userId,
      enabled: true,
      isSuspended: false,
      maxKeys: 50,
      maxProjects: 50,
      maxRateLimitPerMin: 1000,
      dailyRequestLimit: 0,
      monthlyTokenLimit: 0,
      monthlyBudgetUsd: 0,
      allowedScopes: [...ALL_DEVELOPER_SCOPES],
      allowedModels: [],
      notes: 'Cuenta administradora sin restricciones de cuota.',
      updatedBy: userId,
      updatedAt: new Date().toISOString(),
    };
  }
  return grant ?? defaultApiUserGrant(userId, true);
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'proyecto'}-${suffix}`;
}

/**
 * GET /api/developer/overview
 * Devuelve límites efectivos asignados por el admin, consumo actual y modelos permitidos.
 */
developerRouter.get('/overview', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const limits = buildEffectiveLimits(userId, req.auth!.role, req.auth!.apiGrant);

  const [usage, modelsRes, customPublic] = await Promise.all([
    getOwnerUsageWindow(userId),
    supabase
      .from('models')
      .select('id, api_id, name, category, context_window, status')
      .eq('is_enabled', true)
      .eq('is_public', true)
      .order('is_default', { ascending: false }),
    listEnabledCustomModels(true),
  ]);

  let models = [
    ...(modelsRes.data ?? []).filter((m) => m.status !== 'roadmap'),
    ...customPublic.map((m) => ({
      id: m.id,
      api_id: m.api_id,
      name: `${m.name} (${m.provider_name})`,
      category: m.category,
      context_window: m.context_window,
      status: m.status,
    })),
  ];
  if (models.length === 0) {
    models = [
      {
        id: 'kimi-core-general',
        api_id: 'core/general',
        name: 'Kimi Core General',
        category: 'Conversación',
        context_window: '128K',
        status: 'available',
      },
      {
        id: 'kimi-core-fast',
        api_id: 'core/fast',
        name: 'Kimi Core Fast',
        category: 'Ligero',
        context_window: '64K',
        status: 'available',
      },
    ];
  }

  if (limits.allowedModels.length > 0) {
    models = models.filter(
      (m) => limits.allowedModels.includes(m.id) || limits.allowedModels.includes(m.api_id),
    );
  }

  res.json({
    role: req.auth!.role,
    limits,
    usage,
    pricing: listPricingTable(),
    availableModels: models,
  });
});

/**
 * GET /api/developer/projects
 * Solo lista proyectos creados por el propio usuario.
 */
developerRouter.get('/projects', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;

  const { data, error } = await supabase
    .from('projects')
    .select('id, name, slug, description, environment, default_model_id, status, created_at')
    .eq('created_by', userId)
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar tus proyectos.' } });
    return;
  }

  res.json({ projects: data ?? [] });
});

developerRouter.post('/projects', async (req, res) => {
  const parsed = developerProjectCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const limits = buildEffectiveLimits(userId, req.auth!.role, req.auth!.apiGrant);

  if (limits.isSuspended) {
    res.status(403).json({
      error: { code: 'api_access_suspended', message: 'Tu acceso API está pausado por un administrador.' },
    });
    return;
  }

  const { count } = await supabase
    .from('projects')
    .select('id', { count: 'exact', head: true })
    .eq('created_by', userId);

  if ((count ?? 0) >= limits.maxProjects) {
    res.status(403).json({
      error: {
        code: 'project_limit_reached',
        message: `Alcanzaste el máximo de ${limits.maxProjects} proyectos permitidos para tu cuenta.`,
      },
    });
    return;
  }

  if (
    parsed.data.default_model_id &&
    limits.allowedModels.length > 0 &&
    !limits.allowedModels.includes(parsed.data.default_model_id)
  ) {
    res.status(403).json({
      error: {
        code: 'model_not_allowed',
        message: 'El modelo predeterminado seleccionado no está habilitado para tu cuenta.',
      },
    });
    return;
  }

  const { data, error } = await supabase
    .from('projects')
    .insert({
      name: parsed.data.name,
      slug: slugifyName(parsed.data.name),
      description: parsed.data.description,
      environment: parsed.data.environment,
      default_model_id: parsed.data.default_model_id || null,
      created_by: userId,
    })
    .select('id, name, slug, description, environment, default_model_id, status, created_at')
    .single();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo crear el proyecto.' } });
    return;
  }

  res.status(201).json({ project: data });
});

developerRouter.delete('/projects/:id', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { error, count } = await supabase
    .from('projects')
    .delete({ count: 'exact' })
    .eq('id', req.params.id)
    .eq('created_by', req.auth!.userId);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar el proyecto.' } });
    return;
  }
  if (!count) {
    res.status(404).json({ error: { code: 'not_found', message: 'Proyecto no encontrado.' } });
    return;
  }
  res.json({ deleted: true });
});

/**
 * GET /api/developer/api-keys
 * Lista únicamente las API Keys pertenecientes al usuario autenticado (nunca expone key_hash).
 */
developerRouter.get('/api-keys', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;

  const { data, error } = await supabase
    .from('api_keys')
    .select('id, name, key_prefix, project_id, permissions, rate_limit_per_min, status, created_at, last_used_at, revoked_at, projects(name)')
    .eq('created_by', userId)
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar tus API Keys.' } });
    return;
  }

  res.json({ apiKeys: data ?? [] });
});

developerRouter.post('/api-keys', async (req, res) => {
  const parsed = developerApiKeyCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const limits = buildEffectiveLimits(userId, req.auth!.role, req.auth!.apiGrant);

  if (limits.isSuspended) {
    res.status(403).json({
      error: { code: 'api_access_suspended', message: 'Tu acceso API está pausado por un administrador.' },
    });
    return;
  }

  // Verificar propiedad del proyecto y cantidad de llaves activas en paralelo
  const [projRes, activeCountRes] = await Promise.all([
    supabase
      .from('projects')
      .select('id, environment')
      .eq('id', parsed.data.project_id)
      .eq('created_by', userId)
      .maybeSingle(),
    supabase
      .from('api_keys')
      .select('id', { count: 'exact', head: true })
      .eq('created_by', userId)
      .eq('status', 'active'),
  ]);

  if (!projRes.data) {
    res.status(404).json({
      error: { code: 'project_not_found', message: 'Selecciona uno de tus propios proyectos.' },
    });
    return;
  }

  if ((activeCountRes.count ?? 0) >= limits.maxKeys) {
    res.status(403).json({
      error: {
        code: 'key_limit_reached',
        message: `Alcanzaste el límite de ${limits.maxKeys} API Keys activas. Revoca una para crear otra.`,
      },
    });
    return;
  }

  // Garantizar que los permisos solicitados estén dentro de los autorizados por el admin
  const allowedSet = new Set(limits.allowedScopes);
  const filteredPermissions = parsed.data.permissions.filter((p) => allowedSet.has(p));
  if (filteredPermissions.length === 0) {
    res.status(403).json({
      error: {
        code: 'scope_not_allowed',
        message: 'Ninguno de los permisos solicitados está habilitado para tu cuenta.',
      },
    });
    return;
  }

  const requestedRate = parsed.data.rate_limit_per_min ?? limits.maxRateLimitPerMin;
  const clampedRate = Math.min(Math.max(1, requestedRate), limits.maxRateLimitPerMin);

  const envType: 'Producción' | 'Desarrollo' | 'Pruebas' =
    projRes.data.environment === 'Producción'
      ? 'Producción'
      : projRes.data.environment === 'Pruebas'
        ? 'Pruebas'
        : 'Desarrollo';
  const generated = generateSecureApiKey(envType);

  const { data, error } = await supabase
    .from('api_keys')
    .insert({
      name: parsed.data.name,
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      project_id: parsed.data.project_id,
      permissions: filteredPermissions,
      rate_limit_per_min: clampedRate,
      status: 'active',
      created_by: userId,
    })
    .select('id, name, key_prefix, project_id, permissions, rate_limit_per_min, status, created_at')
    .single();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo generar la API Key.' } });
    return;
  }

  // Se devuelve la clave completa UNA SOLA VEZ
  res.status(201).json({
    apiKey: data,
    secretKeyOnce: generated.rawKey,
  });
});

developerRouter.post('/api-keys/:id/revoke', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('api_keys')
    .update({ status: 'revoked', revoked_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .eq('created_by', req.auth!.userId)
    .select('id, status, revoked_at')
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo revocar la API Key.' } });
    return;
  }
  if (!data) {
    res.status(404).json({ error: { code: 'not_found', message: 'API Key no encontrada.' } });
    return;
  }
  res.json({ apiKey: data });
});

/**
 * GET /api/developer/usage
 * Gasto estimado en USD, tokens, latencia, gráficas y logs EXCLUSIVAMENTE de las API Keys del usuario.
 */
developerRouter.get('/usage', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const [keysRes, projectsRes] = await Promise.all([
    supabase.from('api_keys').select('id, name, key_prefix, status').eq('created_by', userId),
    supabase.from('projects').select('id, name').eq('created_by', userId),
  ]);

  const userKeys = keysRes.data ?? [];
  const keyIds = userKeys.map((k) => k.id);
  const keyNameMap = new Map(userKeys.map((k) => [k.id, `${k.name} (${k.key_prefix}…)`]));
  const projectMap = new Map((projectsRes.data ?? []).map((p) => [p.id, p.name]));

  if (keyIds.length === 0) {
    res.json({
      periodDays: days,
      metrics: {
        requests: 0,
        successRate: 100,
        errors: 0,
        avgLatencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
      },
      timeline: [],
      byModel: [],
      byKey: [],
      recentLogs: [],
    });
    return;
  }

  const { data: rows, error } = await supabase
    .from('usage_logs')
    .select(
      'id, api_key_id, project_id, model_id, endpoint, status_code, latency_ms, prompt_tokens, completion_tokens, total_tokens, error_message, created_at',
    )
    .in('api_key_id', keyIds)
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar tu consumo.' } });
    return;
  }

  const logs = rows ?? [];
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let latencySum = 0;
  let errors = 0;
  let estimatedCostUsd = 0;

  const byDay = new Map<string, { date: string; requests: number; tokens: number; costUsd: number }>();
  const byModel = new Map<string, { modelId: string; requests: number; tokens: number; costUsd: number }>();
  const byKey = new Map<string, { keyId: string; label: string; requests: number; tokens: number; costUsd: number }>();

  for (const log of logs) {
    const pTok = Number(log.prompt_tokens || 0);
    const cTok = Number(log.completion_tokens || 0);
    const tTok = Number(log.total_tokens || pTok + cTok);
    const cost = estimateUsageCostUsd(log.model_id, pTok, cTok);
    const isErr = Number(log.status_code) >= 400;

    promptTokens += pTok;
    completionTokens += cTok;
    totalTokens += tTok;
    latencySum += Number(log.latency_ms || 0);
    if (isErr) errors += 1;
    estimatedCostUsd += cost;

    const dayKey = log.created_at.slice(0, 10);
    const dayEntry = byDay.get(dayKey) ?? { date: dayKey, requests: 0, tokens: 0, costUsd: 0 };
    dayEntry.requests += 1;
    dayEntry.tokens += tTok;
    dayEntry.costUsd = Number((dayEntry.costUsd + cost).toFixed(6));
    byDay.set(dayKey, dayEntry);

    const modEntry = byModel.get(log.model_id) ?? {
      modelId: log.model_id,
      requests: 0,
      tokens: 0,
      costUsd: 0,
    };
    modEntry.requests += 1;
    modEntry.tokens += tTok;
    modEntry.costUsd = Number((modEntry.costUsd + cost).toFixed(6));
    byModel.set(log.model_id, modEntry);

    const kId = log.api_key_id || 'unknown';
    const keyEntry = byKey.get(kId) ?? {
      keyId: kId,
      label: keyNameMap.get(kId) ?? 'API Key',
      requests: 0,
      tokens: 0,
      costUsd: 0,
    };
    keyEntry.requests += 1;
    keyEntry.tokens += tTok;
    keyEntry.costUsd = Number((keyEntry.costUsd + cost).toFixed(6));
    byKey.set(kId, keyEntry);
  }

  const timeline = Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));

  res.json({
    periodDays: days,
    metrics: {
      requests: logs.length,
      successRate: logs.length > 0 ? Math.round(((logs.length - errors) / logs.length) * 100) : 100,
      errors,
      avgLatencyMs: logs.length > 0 ? Math.round(latencySum / logs.length) : 0,
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    },
    timeline,
    byModel: Array.from(byModel.values()).sort((a, b) => b.costUsd - a.costUsd),
    byKey: Array.from(byKey.values()).sort((a, b) => b.costUsd - a.costUsd),
    recentLogs: logs.slice(0, 60).map((l) => ({
      ...l,
      key_label: keyNameMap.get(l.api_key_id ?? '') ?? 'API Key',
      project_name: projectMap.get(l.project_id ?? '') ?? 'Proyecto',
      estimated_cost_usd: estimateUsageCostUsd(
        l.model_id,
        Number(l.prompt_tokens || 0),
        Number(l.completion_tokens || 0),
      ),
    })),
  });
});
