import { Router } from 'express';
import { requireApiKey } from '../auth/middleware.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { resolveModelRoute } from '../providers/registry.ts';
import { recordUsageLog } from '../security/auditLogger.ts';
import { listEnabledCustomModels } from '../security/customProviders.ts';
import { buildSafeSystemInstruction } from '../security/promptGuard.ts';
import { v1AgentChatSchema, v1ChatCompletionsSchema } from '../security/validators.ts';

export const v1Router = Router();

/**
 * GET /v1/models
 * Scope requerido: models:read
 */
v1Router.get('/models', requireApiKey('models:read'), async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const [dbRes, customModels] = await Promise.all([
    supabase
      .from('models')
      .select('id, api_id, name, origin, category, context_window, status, is_enabled')
      .eq('is_enabled', true),
    listEnabledCustomModels(false),
  ]);

  if (dbRes.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al listar modelos.' } });
    return;
  }

  const allowed = req.apiKey!.allowedModels;
  const isAllowed = (id: string, apiId: string) =>
    allowed.length === 0 || allowed.includes(id) || allowed.includes(apiId);

  const combined = [
    ...(dbRes.data ?? [])
      .filter((m) => isAllowed(m.id, m.api_id))
      .map((m) => ({
        id: m.api_id,
        object: 'model',
        name: m.name,
        origin: m.origin,
        category: m.category,
        context_window: m.context_window,
        status: m.status,
      })),
    ...customModels
      .filter((m) => isAllowed(m.id, m.api_id))
      .map((m) => ({
        id: m.api_id,
        object: 'model',
        name: m.name,
        origin: 'external',
        category: m.category,
        context_window: m.context_window,
        status: m.status,
      })),
  ];

  res.json({
    object: 'list',
    data: combined,
  });
});

/**
 * GET /v1/usage
 * Scope requerido: usage:read — devuelve únicamente el consumo del proyecto de la API Key.
 */
v1Router.get('/usage', requireApiKey('usage:read'), async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('usage_logs')
    .select('model_id, endpoint, status_code, latency_ms, prompt_tokens, completion_tokens, total_tokens, created_at')
    .eq('project_id', req.apiKey!.projectId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar consumo.' } });
    return;
  }

  const rows = data ?? [];
  const totalTokens = rows.reduce((acc, r) => acc + Number(r.total_tokens || 0), 0);
  const totalRequests = rows.length;
  const errors = rows.filter((r) => Number(r.status_code) >= 400).length;

  res.json({
    project_id: req.apiKey!.projectId,
    summary: {
      requests: totalRequests,
      total_tokens: totalTokens,
      errors,
    },
    recent: rows.slice(0, 50),
  });
});

/**
 * POST /v1/chat/completions
 * Scope requerido: chat:write — contrato estándar desacoplado del proveedor real.
 */
v1Router.post('/chat/completions', requireApiKey('chat:write'), async (req, res) => {
  const parsed = v1ChatCompletionsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Payload inválido.' },
    });
    return;
  }

  const route = await resolveModelRoute(parsed.data.model);
  if (
    req.apiKey!.allowedModels.length > 0 &&
    !req.apiKey!.allowedModels.includes(route.logicalModelId) &&
    !req.apiKey!.allowedModels.includes(route.apiId)
  ) {
    res.status(403).json({
      error: {
        code: 'model_not_allowed',
        message: `El modelo ${route.apiId} no está habilitado para tu cuenta por el administrador.`,
      },
    });
    return;
  }

  if (!route.adapter.isConfigured()) {
    res.status(503).json({
      error: { code: 'provider_unavailable', message: 'El proveedor activo no está configurado.' },
    });
    return;
  }

  const systemParts = parsed.data.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const systemInstruction = buildSafeSystemInstruction(
    systemParts ? { customInstructions: systemParts } : null,
  );

  const start = Date.now();
  const effectiveThinking =
    route.logicalModelId.includes('fast') || route.providerModelName.includes('flash-lite')
      ? 'minimal'
      : 'low';

  try {
    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: parsed.data.messages,
      systemInstruction,
      thinkingLevel: effectiveThinking,
    });

    await recordUsageLog({
      source: 'api_v1',
      projectId: req.apiKey!.projectId,
      apiKeyId: req.apiKey!.id,
      providerId: route.providerId,
      modelId: route.logicalModelId,
      endpoint: 'POST /v1/chat/completions',
      statusCode: 200,
      latencyMs: result.latencyMs,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
    });

    res.json({
      id: `kimi_cmpl_${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: route.apiId,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: result.content },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        total_tokens: result.promptTokens + result.completionTokens,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Error de inferencia.';
    await recordUsageLog({
      source: 'api_v1',
      projectId: req.apiKey!.projectId,
      apiKeyId: req.apiKey!.id,
      providerId: route.providerId,
      modelId: route.logicalModelId,
      endpoint: 'POST /v1/chat/completions',
      statusCode: 502,
      latencyMs: Date.now() - start,
      promptTokens: 0,
      completionTokens: 0,
      errorMessage: msg,
    });
    res.status(502).json({ error: { code: 'upstream_error', message: msg } });
  }
});

/**
 * POST /v1/agents/chat
 * Scope requerido: chat:write — ejecuta inferencia con el perfil de un agente existente.
 */
v1Router.post('/agents/chat', requireApiKey('chat:write'), async (req, res) => {
  const parsed = v1AgentChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Payload inválido.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data: agent } = await supabase
    .from('agents')
    .select('id, name, personality, custom_instructions, goal, communication_style, default_model_id')
    .eq('id', parsed.data.agent_id)
    .maybeSingle();

  if (!agent) {
    res.status(404).json({ error: { code: 'not_found', message: 'Agente no encontrado.' } });
    return;
  }

  const route = await resolveModelRoute(agent.default_model_id);
  if (
    req.apiKey!.allowedModels.length > 0 &&
    !req.apiKey!.allowedModels.includes(route.logicalModelId) &&
    !req.apiKey!.allowedModels.includes(route.apiId)
  ) {
    res.status(403).json({
      error: {
        code: 'model_not_allowed',
        message: `El modelo ${route.apiId} no está habilitado para tu cuenta por el administrador.`,
      },
    });
    return;
  }

  if (!route.adapter.isConfigured()) {
    res.status(503).json({
      error: { code: 'provider_unavailable', message: 'El proveedor activo no está configurado.' },
    });
    return;
  }

  const systemInstruction = buildSafeSystemInstruction({
    name: agent.name,
    personality: agent.personality,
    customInstructions: agent.custom_instructions,
    goal: agent.goal,
    communicationStyle: agent.communication_style,
  });

  const start = Date.now();
  try {
    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: [{ role: 'user', content: parsed.data.message }],
      systemInstruction,
    });

    await recordUsageLog({
      source: 'api_v1',
      projectId: req.apiKey!.projectId,
      apiKeyId: req.apiKey!.id,
      agentId: agent.id,
      providerId: route.providerId,
      modelId: route.logicalModelId,
      endpoint: 'POST /v1/agents/chat',
      statusCode: 200,
      latencyMs: result.latencyMs,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
    });

    res.json({
      agent_id: agent.id,
      model: route.apiId,
      reply: result.content,
      usage: {
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        total_tokens: result.promptTokens + result.completionTokens,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Error de inferencia.';
    await recordUsageLog({
      source: 'api_v1',
      projectId: req.apiKey!.projectId,
      apiKeyId: req.apiKey!.id,
      agentId: agent.id,
      providerId: route.providerId,
      modelId: route.logicalModelId,
      endpoint: 'POST /v1/agents/chat',
      statusCode: 502,
      latencyMs: Date.now() - start,
      promptTokens: 0,
      completionTokens: 0,
      errorMessage: msg,
    });
    res.status(502).json({ error: { code: 'upstream_error', message: msg } });
  }
});
