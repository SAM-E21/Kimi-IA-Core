import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../auth/middleware.ts';
import { getEnv, getServiceStatus } from '../config/env.ts';
import { loadSiteContent } from '../config/siteContent.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { listAdaptersStatus, resolveModelRoute } from '../providers/registry.ts';
import { listEnabledCustomModels } from '../security/customProviders.ts';
import { recordUsageLog } from '../security/auditLogger.ts';
import { buildSafeSystemInstruction } from '../security/promptGuard.ts';
import { createIpRateLimitMiddleware } from '../security/rateLimiter.ts';
import {
  createFolderRecord,
  loadUserAiPreferences,
  loadUserFoldersStore,
  saveUserAiPreferences,
  saveUserFoldersStore,
} from '../security/userWorkspace.ts';
import {
  agentCreateSchema,
  agentUpdateSchema,
  conversationUpdateSchema,
  messageEditSchema,
  previewChatRequestSchema,
  profileUpdateSchema,
  publicChatRequestSchema,
  userFolderCreateSchema,
  userFolderUpdateSchema,
} from '../security/validators.ts';

export const publicRouter = Router();

const previewRateLimit = createIpRateLimitMiddleware({
  prefix: 'preview_chat',
  limit: 20,
  windowMs: 60_000,
});

function writeSseEvent(res: Response, event: string, payload: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

/**
 * Configuración pública NO sensible para inicializar el cliente Supabase en el navegador.
 * Jamás expone SERVICE_ROLE_KEY ni claves de proveedores de IA.
 */
publicRouter.get('/config/public', (_req, res) => {
  const env = getEnv();
  const status = getServiceStatus();
  res.json({
    supabaseUrl: status.supabaseClientConfigured ? env.supabaseUrl : null,
    supabaseAnonKey: status.supabaseClientConfigured ? env.supabaseAnonKey : null,
    services: {
      supabaseConfigured: status.supabaseConfigured,
      aiProviderConfigured:
        status.geminiConfigured || status.openaiConfigured || status.kimiClusterConfigured,
      geminiConfigured: status.geminiConfigured,
    },
  });
});

/**
 * Contenido público del sitio (Sobre nosotros, modelos/familias, blog publicado y términos).
 */
publicRouter.get('/site-content', async (_req, res) => {
  try {
    const content = await loadSiteContent();
    res.json({
      brand: content.brand,
      families: content.families,
      posts: content.posts.filter((p) => p.published),
      terms: content.terms,
      updatedAt: content.updatedAt,
    });
  } catch {
    res.status(500).json({
      error: { code: 'db_error', message: 'No se pudo cargar la información del sitio.' },
    });
  }
});

publicRouter.get('/health', async (_req, res) => {
  const status = getServiceStatus();
  let dbReady = false;
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.from('user_roles').select('user_id').limit(1);
    dbReady = !error;
  }

  res.json({
    status: 'ok',
    supabaseConfigured: status.supabaseConfigured,
    dbReady,
    aiReady: status.geminiConfigured || status.openaiConfigured || status.kimiClusterConfigured,
    adapters: listAdaptersStatus().map((a) => ({ id: a.id, configured: a.configured })),
    timestamp: new Date().toISOString(),
  });
});

function enrichPublicModel(m: {
  id: string;
  name: string;
  category: string;
  description: string;
  context_window: string;
  is_default: boolean;
  status: string;
  provider_id?: string | null;
  task_type?: string | null;
  capabilities?: string[] | null;
}) {
  const caps = (m.capabilities ?? []).map((c) => c.toLowerCase());
  const isGemini = m.provider_id === 'gemini' || m.id.startsWith('kimi-core-');
  const isRoadmap = m.status === 'roadmap' || m.provider_id === 'kimi';
  const supportsImages =
    !isRoadmap &&
    (isGemini ||
      m.task_type === 'multimodal' ||
      caps.some((c) => c.includes('imagen') || c.includes('vision') || c.includes('multimodal')));
  const supportsFiles =
    !isRoadmap &&
    (isGemini ||
      m.task_type === 'multimodal' ||
      caps.some((c) => c.includes('archivo') || c.includes('pdf') || c.includes('document') || c.includes('multimodal')));

  return {
    id: m.id,
    name: m.name,
    category: m.category,
    description: m.description,
    context_window: m.context_window,
    is_default: m.is_default,
    status: m.status,
    supports_images: supportsImages,
    supports_files: supportsFiles,
    capabilities: m.capabilities ?? [],
  };
}

/**
 * Modelos públicos habilitados para usuarios normales (sin información interna de proveedores).
 */
publicRouter.get('/models', async (_req, res) => {
  const supabase = getSupabaseAdmin();
  const customPublic = await listEnabledCustomModels(true);
  const formattedCustom = customPublic.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    description: m.description,
    context_window: m.context_window,
    is_default: m.is_default,
    status: m.status,
    supports_images: m.supports_images,
    supports_files: m.supports_files,
    capabilities: m.capabilities,
  }));
  const hasCustomDefault = formattedCustom.some((m) => m.is_default);

  if (supabase) {
    const { data, error } = await supabase
      .from('models')
      .select('id, name, category, description, context_window, is_default, status, provider_id, task_type, capabilities')
      .eq('is_enabled', true)
      .eq('is_public', true)
      .order('is_default', { ascending: false });

    if (!error && data && data.length > 0) {
      const builtIn = data.map((m) => ({
        ...enrichPublicModel(m),
        is_default: hasCustomDefault ? false : Boolean(m.is_default),
      }));
      const merged = [...builtIn, ...formattedCustom].sort(
        (a, b) => Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)),
      );
      res.json({ models: merged, source: 'supabase' });
      return;
    }
  }

  if (formattedCustom.length > 0) {
    res.json({ models: formattedCustom, source: 'custom' });
    return;
  }

  // Catálogo público mínimo cuando Supabase aún no tiene seed cargado
  res.json({
    models: [
      {
        id: 'kimi-core-general',
        name: 'Kimi Core General',
        category: 'Conversación',
        description: 'Modelo principal para conversación, análisis, imágenes y archivos.',
        context_window: '128K',
        is_default: true,
        status: getServiceStatus().geminiConfigured ? 'available' : 'roadmap',
        supports_images: true,
        supports_files: true,
        capabilities: ['Streaming SSE', 'Markdown', 'Imágenes', 'Archivos PDF/texto'],
      },
      {
        id: 'kimi-core-fast',
        name: 'Kimi Core Fast',
        category: 'Ligero',
        description: 'Respuestas ágiles para consultas breves, imágenes y documentos.',
        context_window: '64K',
        is_default: false,
        status: getServiceStatus().geminiConfigured ? 'available' : 'roadmap',
        supports_images: true,
        supports_files: true,
        capabilities: ['Baja latencia', 'Streaming SSE', 'Imágenes', 'Archivos'],
      },
    ],
    source: 'fallback',
  });
});

/**
 * Vista previa de chat real con el proveedor del servidor (Gemini) antes de conectar Supabase.
 * No guarda datos ni otorga acceso a funciones administrativas ni de cuenta.
 */
publicRouter.post('/public/preview-chat', previewRateLimit, async (req, res) => {
  const parsed = previewChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Solicitud inválida.' },
    });
    return;
  }

  const route = await resolveModelRoute(parsed.data.modelId);
  if (!route.adapter.isConfigured()) {
    res.status(503).json({
      error: {
        code: 'provider_not_configured',
        message: 'El proveedor de IA aún no está configurado en el servidor.',
      },
    });
    return;
  }

  const hasAttachments = parsed.data.messages.some((m) => m.attachments && m.attachments.length > 0);
  if (hasAttachments && route.providerId !== 'gemini') {
    res.status(400).json({
      error: {
        code: 'unsupported_attachments',
        message: 'El modelo seleccionado no admite imágenes ni archivos adjuntos.',
      },
    });
    return;
  }

  const systemInstruction = buildSafeSystemInstruction(parsed.data.agentPersona ?? null);
  const effectiveThinking =
    parsed.data.thinkingLevel ??
    (route.logicalModelId.includes('fast') || route.providerModelName.includes('flash-lite')
      ? 'minimal'
      : 'low');

  if (parsed.data.stream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const result = await route.adapter.stream(
        {
          model: route.providerModelName,
          messages: parsed.data.messages,
          systemInstruction,
          thinkingLevel: effectiveThinking,
        },
        (chunk) => {
          writeSseEvent(res, 'delta', { text: chunk });
        },
      );
      writeSseEvent(res, 'done', {
        tokensEstimate: result.promptTokens + result.completionTokens,
        latencyMs: result.latencyMs,
      });
    } catch (error) {
      writeSseEvent(res, 'error', {
        message: error instanceof Error ? error.message : 'Error procesando la respuesta.',
      });
    } finally {
      res.end();
    }
    return;
  }

  try {
    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: parsed.data.messages,
      systemInstruction,
      thinkingLevel: effectiveThinking,
    });
    res.json({
      content: result.content,
      tokensEstimate: result.promptTokens + result.completionTokens,
      latencyMs: result.latencyMs,
    });
  } catch (error) {
    res.status(502).json({
      error: {
        code: 'upstream_error',
        message: error instanceof Error ? error.message : 'Error del proveedor de IA.',
      },
    });
  }
});

// ==============================================================================
// RUTAS AUTENTICADAS DE USUARIO (Supabase Auth + Propiedad estricta por user_id)
// ==============================================================================

publicRouter.get('/profile', requireAuth, async (req: Request, res: Response) => {
  const supabase = getSupabaseAdmin()!;
  const [{ data: profile }, preferences] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, display_name, avatar_url, preferred_model_id, response_style, created_at')
      .eq('id', req.auth!.userId)
      .maybeSingle(),
    loadUserAiPreferences(req.auth!.userId),
  ]);

  res.json({
    profile: profile ?? {
      id: req.auth!.userId,
      email: req.auth!.email,
      display_name: req.auth!.email.split('@')[0],
      avatar_url: null,
      preferred_model_id: null,
      response_style: 'equilibrado',
    },
    preferences,
    role: req.auth!.role,
    apiAccess: req.auth!.apiGrant
      ? {
          enabled: req.auth!.apiGrant.enabled,
          isSuspended: req.auth!.apiGrant.isSuspended,
          maxKeys: req.auth!.apiGrant.maxKeys,
          maxProjects: req.auth!.apiGrant.maxProjects,
          maxRateLimitPerMin: req.auth!.apiGrant.maxRateLimitPerMin,
          dailyRequestLimit: req.auth!.apiGrant.dailyRequestLimit,
          monthlyTokenLimit: req.auth!.apiGrant.monthlyTokenLimit,
          monthlyBudgetUsd: req.auth!.apiGrant.monthlyBudgetUsd,
        }
      : null,
  });
});

publicRouter.patch('/profile', requireAuth, async (req: Request, res: Response) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const profilePatch: Record<string, unknown> = {};
  if (parsed.data.display_name !== undefined) profilePatch.display_name = parsed.data.display_name;
  if (parsed.data.preferred_model_id !== undefined) {
    profilePatch.preferred_model_id = parsed.data.preferred_model_id || null;
  }
  if (parsed.data.response_style !== undefined) {
    profilePatch.response_style = parsed.data.response_style;
  }

  const prefsPatch: Record<string, unknown> = {};
  if (parsed.data.avatarText !== undefined) prefsPatch.avatarText = parsed.data.avatarText;
  if (parsed.data.accentColor !== undefined) prefsPatch.accentColor = parsed.data.accentColor;
  if (parsed.data.aboutUser !== undefined) prefsPatch.aboutUser = parsed.data.aboutUser;
  if (parsed.data.customInstructions !== undefined) {
    prefsPatch.customInstructions = parsed.data.customInstructions;
  }
  if (parsed.data.tone !== undefined) prefsPatch.tone = parsed.data.tone;
  if (parsed.data.responseLength !== undefined) {
    prefsPatch.responseLength = parsed.data.responseLength;
  }
  if (parsed.data.language !== undefined) prefsPatch.language = parsed.data.language;
  if (parsed.data.useCustomPreferences !== undefined) {
    prefsPatch.useCustomPreferences = parsed.data.useCustomPreferences;
  }

  const [profileResult, preferences] = await Promise.all([
    Object.keys(profilePatch).length > 0
      ? supabase
          .from('profiles')
          .update(profilePatch)
          .eq('id', req.auth!.userId)
          .select('id, email, display_name, avatar_url, preferred_model_id, response_style')
          .single()
      : supabase
          .from('profiles')
          .select('id, email, display_name, avatar_url, preferred_model_id, response_style')
          .eq('id', req.auth!.userId)
          .maybeSingle(),
    Object.keys(prefsPatch).length > 0
      ? saveUserAiPreferences(req.auth!.userId, prefsPatch)
      : loadUserAiPreferences(req.auth!.userId),
  ]);

  if (profileResult.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar el perfil.' } });
    return;
  }

  res.json({ profile: profileResult.data, preferences });
});

// --- Carpetas / proyectos personales del usuario (independientes de Admin) ---
publicRouter.get('/folders', requireAuth, async (req, res) => {
  try {
    const store = await loadUserFoldersStore(req.auth!.userId);
    res.json({ folders: store.folders, conversationMap: store.conversationMap });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar carpetas.' } });
  }
});

publicRouter.post('/folders', requireAuth, async (req, res) => {
  const parsed = userFolderCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  try {
    const store = await loadUserFoldersStore(req.auth!.userId);
    if (store.folders.length >= 40) {
      res.status(400).json({
        error: { code: 'folder_limit', message: 'Alcanzaste el máximo de 40 carpetas personales.' },
      });
      return;
    }
    const folder = createFolderRecord(parsed.data);
    store.folders = [folder, ...store.folders];
    await saveUserFoldersStore(req.auth!.userId, store);
    res.status(201).json({ folder });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo crear la carpeta.' } });
  }
});

publicRouter.patch('/folders/:id', requireAuth, async (req, res) => {
  const parsed = userFolderUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  try {
    const store = await loadUserFoldersStore(req.auth!.userId);
    const idx = store.folders.findIndex((f) => f.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: { code: 'not_found', message: 'Carpeta no encontrada.' } });
      return;
    }
    const prev = store.folders[idx];
    const updated = {
      ...prev,
      ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description.trim() } : {}),
      ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
      ...(parsed.data.instructions !== undefined ? { instructions: parsed.data.instructions.trim() } : {}),
      ...(parsed.data.defaultModelId !== undefined
        ? { defaultModelId: parsed.data.defaultModelId || null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    store.folders[idx] = updated;
    await saveUserFoldersStore(req.auth!.userId, store);
    res.json({ folder: updated });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar la carpeta.' } });
  }
});

publicRouter.delete('/folders/:id', requireAuth, async (req, res) => {
  try {
    const store = await loadUserFoldersStore(req.auth!.userId);
    const exists = store.folders.some((f) => f.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: { code: 'not_found', message: 'Carpeta no encontrada.' } });
      return;
    }
    store.folders = store.folders.filter((f) => f.id !== req.params.id);
    for (const [convId, fId] of Object.entries(store.conversationMap)) {
      if (fId === req.params.id) {
        delete store.conversationMap[convId];
      }
    }
    await saveUserFoldersStore(req.auth!.userId, store);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar la carpeta.' } });
  }
});

// --- Agentes personalizados ---
publicRouter.get('/agents', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('agents')
    .select('*')
    .eq('user_id', req.auth!.userId)
    .order('updated_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar agentes.' } });
    return;
  }
  res.json({ agents: data ?? [] });
});

publicRouter.post('/agents', requireAuth, async (req, res) => {
  const parsed = agentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('agents')
    .insert({
      ...parsed.data,
      user_id: req.auth!.userId,
      default_model_id: parsed.data.default_model_id || null,
    })
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo crear el agente.' } });
    return;
  }
  res.status(201).json({ agent: data });
});

publicRouter.patch('/agents/:id', requireAuth, async (req, res) => {
  const parsed = agentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('agents')
    .update({ ...parsed.data, default_model_id: parsed.data.default_model_id ?? undefined })
    .eq('id', req.params.id)
    .eq('user_id', req.auth!.userId)
    .select('*')
    .maybeSingle();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al actualizar el agente.' } });
    return;
  }
  if (!data) {
    res.status(404).json({ error: { code: 'not_found', message: 'Agente no encontrado.' } });
    return;
  }
  res.json({ agent: data });
});

publicRouter.post('/agents/:id/duplicate', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data: source } = await supabase
    .from('agents')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.auth!.userId)
    .maybeSingle();

  if (!source) {
    res.status(404).json({ error: { code: 'not_found', message: 'Agente no encontrado.' } });
    return;
  }

  const { data, error } = await supabase
    .from('agents')
    .insert({
      user_id: req.auth!.userId,
      name: `${source.name} (Copia)`.slice(0, 80),
      description: source.description,
      avatar: source.avatar,
      personality: source.personality,
      custom_instructions: source.custom_instructions,
      goal: source.goal,
      communication_style: source.communication_style,
      default_model_id: source.default_model_id,
    })
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo duplicar el agente.' } });
    return;
  }
  res.status(201).json({ agent: data });
});

publicRouter.delete('/agents/:id', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { error, count } = await supabase
    .from('agents')
    .delete({ count: 'exact' })
    .eq('id', req.params.id)
    .eq('user_id', req.auth!.userId);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar el agente.' } });
    return;
  }
  if (!count) {
    res.status(404).json({ error: { code: 'not_found', message: 'Agente no encontrado.' } });
    return;
  }
  res.json({ deleted: true });
});

// --- Conversaciones y mensajes ---
publicRouter.get('/conversations', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : undefined;
  const folderFilter = typeof req.query.folderId === 'string' ? req.query.folderId : undefined;
  const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  let query = supabase
    .from('conversations')
    .select('id, title, agent_id, model_id, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (agentId) {
    query = query.eq('agent_id', agentId);
  }

  const [convsRes, folderStore] = await Promise.all([query, loadUserFoldersStore(userId)]);
  let data = convsRes.data;
  if (convsRes.error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar conversaciones.' } });
    return;
  }

  if (req.auth!.role === 'ADMIN' && data && data.length > 0) {
    const dedicated = await supabase
      .from('conversations')
      .select('id')
      .eq('user_id', userId)
      .eq('is_admin_private', true);

    if (!dedicated.error) {
      const privateIds = new Set((dedicated.data ?? []).map((r) => r.id));
      data = data.filter((c) => !privateIds.has(c.id));
    } else {
      const { data: metaRow } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', `admin_chats_meta_${userId}`)
        .maybeSingle();
      if (metaRow?.value && typeof metaRow.value === 'object' && !Array.isArray(metaRow.value)) {
        const metaMap = metaRow.value as Record<string, { is_admin_private?: boolean }>;
        data = data.filter((c) => !metaMap[c.id]?.is_admin_private);
      }
    }
  }

  let items = (data ?? []).map((c) => ({
    ...c,
    folder_id: folderStore.conversationMap[c.id] ?? null,
    match_snippet: null as string | null,
  }));

  if (folderFilter === '__none__') {
    items = items.filter((c) => !c.folder_id);
  } else if (folderFilter) {
    items = items.filter((c) => c.folder_id === folderFilter);
  }

  if (searchQuery.length >= 2 && items.length > 0) {
    const allowedIds = new Set(items.map((c) => c.id));
    const safePattern = `%${searchQuery.replace(/[%_\\]/g, '\\$&')}%`;
    const { data: matchedMsgs } = await supabase
      .from('messages')
      .select('conversation_id, content')
      .eq('user_id', userId)
      .ilike('content', safePattern)
      .order('created_at', { ascending: false })
      .limit(120);

    const snippetMap = new Map<string, string>();
    for (const m of matchedMsgs ?? []) {
      if (!allowedIds.has(m.conversation_id) || snippetMap.has(m.conversation_id)) continue;
      const raw = String(m.content || '').replace(/\s+/g, ' ').trim();
      const idx = raw.toLowerCase().indexOf(searchQuery);
      if (idx >= 0) {
        const startIdx = Math.max(0, idx - 28);
        const endIdx = Math.min(raw.length, idx + searchQuery.length + 42);
        const prefix = startIdx > 0 ? '…' : '';
        const suffix = endIdx < raw.length ? '…' : '';
        snippetMap.set(m.conversation_id, `${prefix}${raw.slice(startIdx, endIdx)}${suffix}`);
      }
    }

    items = items
      .filter((c) => c.title.toLowerCase().includes(searchQuery) || snippetMap.has(c.id))
      .map((c) => ({ ...c, match_snippet: snippetMap.get(c.id) ?? null }));
  }

  res.json({ conversations: items });
});

publicRouter.patch('/conversations/:id', requireAuth, async (req, res) => {
  const parsed = conversationUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const { data: conv } = await supabase
    .from('conversations')
    .select('id, title')
    .eq('id', req.params.id)
    .eq('user_id', userId)
    .maybeSingle();

  if (!conv) {
    res.status(404).json({ error: { code: 'not_found', message: 'Conversación no encontrada.' } });
    return;
  }

  let updatedTitle = conv.title;
  if (parsed.data.title !== undefined) {
    const { data: up, error } = await supabase
      .from('conversations')
      .update({ title: parsed.data.title })
      .eq('id', req.params.id)
      .eq('user_id', userId)
      .select('title')
      .single();
    if (error) {
      res.status(500).json({ error: { code: 'db_error', message: 'No se pudo renombrar el chat.' } });
      return;
    }
    updatedTitle = up.title;
  }

  let folderId: string | null | undefined;
  if (parsed.data.folderId !== undefined) {
    const store = await loadUserFoldersStore(userId);
    if (parsed.data.folderId !== null && !store.folders.some((f) => f.id === parsed.data.folderId)) {
      res.status(404).json({ error: { code: 'folder_not_found', message: 'Carpeta no encontrada.' } });
      return;
    }
    if (parsed.data.folderId === null) {
      delete store.conversationMap[req.params.id];
      folderId = null;
    } else {
      store.conversationMap[req.params.id] = parsed.data.folderId;
      folderId = parsed.data.folderId;
    }
    await saveUserFoldersStore(userId, store);
  }

  res.json({ id: req.params.id, title: updatedTitle, folder_id: folderId });
});

publicRouter.get('/conversations/:id/messages', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const { data: conv } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', req.params.id)
    .eq('user_id', req.auth!.userId)
    .maybeSingle();

  if (!conv) {
    res.status(404).json({ error: { code: 'not_found', message: 'Conversación no encontrada.' } });
    return;
  }

  const { data, error } = await supabase
    .from('messages')
    .select('id, role, content, model_id, tokens_estimate, latency_ms, is_error, created_at')
    .eq('conversation_id', req.params.id)
    .eq('user_id', req.auth!.userId)
    .order('created_at', { ascending: true });

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar mensajes.' } });
    return;
  }
  res.json({ messages: data ?? [] });
});

/**
 * Edita un mensaje del usuario y elimina los mensajes posteriores para regenerar desde ahí.
 */
publicRouter.patch('/conversations/:id/messages/:messageId', requireAuth, async (req, res) => {
  const parsed = messageEditSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Contenido inválido.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const { data: targetMsg } = await supabase
    .from('messages')
    .select('id, role, created_at')
    .eq('id', req.params.messageId)
    .eq('conversation_id', req.params.id)
    .eq('user_id', userId)
    .maybeSingle();

  if (!targetMsg || targetMsg.role !== 'user') {
    res.status(404).json({
      error: { code: 'not_found', message: 'Solo puedes editar mensajes propios enviados por ti.' },
    });
    return;
  }

  const { error: updErr } = await supabase
    .from('messages')
    .update({ content: parsed.data.content })
    .eq('id', targetMsg.id)
    .eq('user_id', userId);

  if (updErr) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar el mensaje.' } });
    return;
  }

  // Eliminar mensajes posteriores en esta misma conversación para regenerar limpiamente
  await supabase
    .from('messages')
    .delete()
    .eq('conversation_id', req.params.id)
    .eq('user_id', userId)
    .gt('created_at', targetMsg.created_at);

  await supabase
    .from('conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', req.params.id)
    .eq('user_id', userId);

  res.json({ id: targetMsg.id, content: parsed.data.content, truncatedAfter: true });
});

publicRouter.delete('/conversations/:id', requireAuth, async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const { error, count } = await supabase
    .from('conversations')
    .delete({ count: 'exact' })
    .eq('id', req.params.id)
    .eq('user_id', userId);

  if (error) {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar la conversación.' } });
    return;
  }
  if (!count) {
    res.status(404).json({ error: { code: 'not_found', message: 'Conversación no encontrada.' } });
    return;
  }

  // Limpiar referencia de carpeta si existía
  loadUserFoldersStore(userId)
    .then((store) => {
      if (store.conversationMap[req.params.id]) {
        delete store.conversationMap[req.params.id];
        return saveUserFoldersStore(userId, store);
      }
      return undefined;
    })
    .catch(() => undefined);

  res.json({ deleted: true });
});

/**
 * Chat autenticado con persistencia real en Supabase y streaming SSE.
 */
publicRouter.post('/chat', requireAuth, async (req, res) => {
  const parsed = publicChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Solicitud inválida.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  let conversationId = parsed.data.conversationId ?? null;
  let agentRow: {
    id: string;
    name: string;
    personality: string;
    custom_instructions: string;
    goal: string;
    communication_style: string;
    default_model_id: string | null;
  } | null = null;

  if (conversationId) {
    const { data: conv } = await supabase
      .from('conversations')
      .select('id, agent_id, model_id')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!conv) {
      res.status(404).json({ error: { code: 'not_found', message: 'Conversación no encontrada.' } });
      return;
    }

    if (conv.agent_id) {
      const { data: ag } = await supabase
        .from('agents')
        .select('id, name, personality, custom_instructions, goal, communication_style, default_model_id')
        .eq('id', conv.agent_id)
        .eq('user_id', userId)
        .maybeSingle();
      agentRow = ag;
    }
  } else if (parsed.data.agentId) {
    const { data: ag } = await supabase
      .from('agents')
      .select('id, name, personality, custom_instructions, goal, communication_style, default_model_id')
      .eq('id', parsed.data.agentId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!ag) {
      res.status(404).json({ error: { code: 'not_found', message: 'Agente no encontrado.' } });
      return;
    }
    agentRow = ag;
  }

  const [folderStore, userPrefs, profileRowRes] = await Promise.all([
    loadUserFoldersStore(userId),
    loadUserAiPreferences(userId),
    supabase
      .from('profiles')
      .select('response_style, preferred_model_id')
      .eq('id', userId)
      .maybeSingle(),
  ]);

  const activeFolderId =
    parsed.data.folderId !== undefined
      ? parsed.data.folderId
      : conversationId
        ? folderStore.conversationMap[conversationId] ?? null
        : null;
  const activeFolder = activeFolderId
    ? folderStore.folders.find((f) => f.id === activeFolderId) ?? null
    : null;

  const requestedModel =
    parsed.data.modelId ||
    agentRow?.default_model_id ||
    activeFolder?.defaultModelId ||
    profileRowRes.data?.preferred_model_id ||
    undefined;
  const route = await resolveModelRoute(requestedModel);

  if (!route.adapter.isConfigured()) {
    res.status(503).json({
      error: {
        code: 'provider_not_configured',
        message: 'El proveedor de IA configurado no tiene credenciales activas en el servidor.',
      },
    });
    return;
  }

  const attachments = parsed.data.attachments ?? [];
  if (attachments.length > 0 && route.providerId !== 'gemini') {
    res.status(400).json({
      error: {
        code: 'unsupported_attachments',
        message: 'El modelo seleccionado no admite archivos o imágenes adjuntas.',
      },
    });
    return;
  }

  const displayText =
    parsed.data.message.trim() ||
    (attachments.length > 0 ? `Analiza los archivos adjuntos (${attachments.map((a) => a.name).join(', ')}).` : '');
  const persistedUserText =
    attachments.length > 0
      ? `${displayText}\n\n[Adjuntos: ${attachments.map((a) => a.name).join(', ')}]`
      : displayText;

  if (!conversationId) {
    const title = displayText.length > 60 ? `${displayText.slice(0, 60)}…` : displayText;
    const { data: createdConv, error: convErr } = await supabase
      .from('conversations')
      .insert({
        user_id: userId,
        agent_id: agentRow?.id ?? null,
        model_id: route.logicalModelId,
        title,
      })
      .select('id')
      .single();

    if (convErr || !createdConv) {
      res.status(500).json({ error: { code: 'db_error', message: 'No se pudo crear la conversación.' } });
      return;
    }
    conversationId = createdConv.id;

    if (activeFolder && conversationId) {
      folderStore.conversationMap[conversationId] = activeFolder.id;
      await saveUserFoldersStore(userId, folderStore).catch(() => undefined);
    }
  }

  // Cargar los 30 mensajes MÁS RECIENTES (y guardar el mensaje del usuario en paralelo)
  const historyPromise = supabase
    .from('messages')
    .select('role, content')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .eq('is_error', false)
    .order('created_at', { ascending: false })
    .limit(30);

  const userInsertPromise = !parsed.data.regenerate
    ? supabase.from('messages').insert({
        conversation_id: conversationId,
        user_id: userId,
        role: 'user',
        content: persistedUserText,
        model_id: route.logicalModelId,
        provider_id: route.providerId,
      })
    : Promise.resolve({ error: null });

  const [{ data: recentHistoryRows }] = await Promise.all([historyPromise, userInsertPromise]);
  const historyRows = [...(recentHistoryRows ?? [])].reverse();

  let regenRows = historyRows;
  if (parsed.data.regenerate) {
    let lastUserIdx = -1;
    for (let i = historyRows.length - 1; i >= 0; i -= 1) {
      if (historyRows[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    regenRows = lastUserIdx >= 0 ? historyRows.slice(0, lastUserIdx + 1) : [];
  }

  const messagesToSend = parsed.data.regenerate
    ? regenRows.length > 0
      ? regenRows.map((h) => ({
          role: h.role as 'user' | 'assistant' | 'system',
          content: h.content,
        }))
      : [{ role: 'user' as const, content: displayText }]
    : [
        ...historyRows.map((h) => ({
          role: h.role as 'user' | 'assistant' | 'system',
          content: h.content,
        })),
        {
          role: 'user' as const,
          content: displayText,
          ...(attachments.length > 0 ? { attachments } : {}),
        },
      ];

  const effectiveThinking =
    parsed.data.thinkingLevel ??
    (route.logicalModelId.includes('fast') || route.providerModelName.includes('flash-lite')
      ? 'minimal'
      : 'low');

  const systemInstruction = buildSafeSystemInstruction(
    agentRow
      ? {
          name: agentRow.name,
          personality: agentRow.personality,
          customInstructions: agentRow.custom_instructions,
          goal: agentRow.goal,
          communicationStyle: agentRow.communication_style,
        }
      : null,
    {
      userPreferences: userPrefs.useCustomPreferences
        ? {
            responseStyle: profileRowRes.data?.response_style ?? undefined,
            tone: userPrefs.tone,
            responseLength: userPrefs.responseLength,
            language: userPrefs.language,
            aboutUser: userPrefs.aboutUser,
            customInstructions: userPrefs.customInstructions,
          }
        : null,
      folder: activeFolder
        ? { name: activeFolder.name, instructions: activeFolder.instructions }
        : null,
    },
  );

  const start = Date.now();
  if (parsed.data.stream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    writeSseEvent(res, 'meta', { conversationId, modelId: route.logicalModelId });

    try {
      const result = await route.adapter.stream(
        {
          model: route.providerModelName,
          messages: messagesToSend,
          systemInstruction,
          thinkingLevel: effectiveThinking,
        },
        (chunk) => writeSseEvent(res, 'delta', { text: chunk }),
      );

      // Enviar evento 'done' de inmediato y persistir en paralelo sin bloquear la UX
      const totalTokens = result.promptTokens + result.completionTokens;
      await Promise.all([
        supabase.from('messages').insert({
          conversation_id: conversationId,
          user_id: userId,
          role: 'assistant',
          content: result.content,
          model_id: route.logicalModelId,
          provider_id: route.providerId,
          tokens_estimate: totalTokens,
          latency_ms: result.latencyMs,
        }),
        supabase
          .from('conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', conversationId)
          .eq('user_id', userId),
        recordUsageLog({
          source: agentRow ? 'agent_chat' : 'web_chat',
          userId,
          agentId: agentRow?.id ?? null,
          providerId: route.providerId,
          modelId: route.logicalModelId,
          endpoint: 'POST /api/chat',
          statusCode: 200,
          latencyMs: result.latencyMs,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        }),
      ]);

      writeSseEvent(res, 'done', {
        conversationId,
        tokensEstimate: totalTokens,
        latencyMs: result.latencyMs,
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Error del proveedor de IA.';
      await recordUsageLog({
        source: agentRow ? 'agent_chat' : 'web_chat',
        userId,
        agentId: agentRow?.id ?? null,
        providerId: route.providerId,
        modelId: route.logicalModelId,
        endpoint: 'POST /api/chat',
        statusCode: 502,
        latencyMs: Date.now() - start,
        promptTokens: 0,
        completionTokens: 0,
        errorMessage: errMsg,
      });
      writeSseEvent(res, 'error', { message: errMsg, conversationId });
    } finally {
      res.end();
    }
    return;
  }

  try {
    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: messagesToSend,
      systemInstruction,
      thinkingLevel: effectiveThinking,
    });

    const totalTokens = result.promptTokens + result.completionTokens;
    await Promise.all([
      supabase.from('messages').insert({
        conversation_id: conversationId,
        user_id: userId,
        role: 'assistant',
        content: result.content,
        model_id: route.logicalModelId,
        provider_id: route.providerId,
        tokens_estimate: totalTokens,
        latency_ms: result.latencyMs,
      }),
      supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversationId)
        .eq('user_id', userId),
      recordUsageLog({
        source: agentRow ? 'agent_chat' : 'web_chat',
        userId,
        agentId: agentRow?.id ?? null,
        providerId: route.providerId,
        modelId: route.logicalModelId,
        endpoint: 'POST /api/chat',
        statusCode: 200,
        latencyMs: result.latencyMs,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
      }),
    ]);

    res.json({
      conversationId,
      content: result.content,
      tokensEstimate: totalTokens,
      latencyMs: result.latencyMs,
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Error del proveedor de IA.';
    await recordUsageLog({
      source: agentRow ? 'agent_chat' : 'web_chat',
      userId,
      agentId: agentRow?.id ?? null,
      providerId: route.providerId,
      modelId: route.logicalModelId,
      endpoint: 'POST /api/chat',
      statusCode: 502,
      latencyMs: Date.now() - start,
      promptTokens: 0,
      completionTokens: 0,
      errorMessage: errMsg,
    });
    res.status(502).json({ error: { code: 'upstream_error', message: errMsg } });
  }
});
