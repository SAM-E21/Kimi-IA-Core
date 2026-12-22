import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { resolveModelRoute } from '../providers/registry.ts';
import { recordUsageLog } from '../security/auditLogger.ts';
import { buildSafeSystemInstruction } from '../security/promptGuard.ts';
import {
  adminChatRequestSchema,
  adminConversationUpdateSchema,
  adminMemoryCreateSchema,
  adminMemoryUpdateSchema,
} from '../security/validators.ts';

export const adminChatRouter = Router();

export type AdminMemoryScope = 'global' | 'conversation';
export type AdminMemoryCategory =
  | 'general'
  | 'preferencias'
  | 'proyectos'
  | 'decisiones'
  | 'contexto';

export interface AdminMemoryItem {
  id: string;
  user_id: string;
  scope: AdminMemoryScope;
  conversation_id: string | null;
  category: AdminMemoryCategory;
  content: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

interface AdminChatMetaEntry {
  is_admin_private: boolean;
  is_pinned: boolean;
  memory_summary: string;
}

type AdminChatMetaMap = Record<string, AdminChatMetaEntry>;

function writeSseEvent(res: Response, event: string, payload: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the')
  );
}

// ==============================================================================
// Capa de persistencia dual (dedicated table/columns -> system_settings fallback)
// Garantiza persistencia real inmediata en Supabase incluso antes de ejecutar
// supabase/admin_memory.sql.
// ==============================================================================

const settingsMetaKey = (userId: string) => `admin_chats_meta_${userId}`;
const settingsMemoriesKey = (userId: string) => `admin_memories_${userId}`;

async function loadFallbackMeta(userId: string): Promise<AdminChatMetaMap> {
  const supabase = getSupabaseAdmin()!;
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', settingsMetaKey(userId))
    .maybeSingle();

  if (data?.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
    return data.value as AdminChatMetaMap;
  }
  return {};
}

async function saveFallbackMeta(userId: string, meta: AdminChatMetaMap): Promise<void> {
  const supabase = getSupabaseAdmin()!;
  await supabase.from('system_settings').upsert({
    key: settingsMetaKey(userId),
    value: meta,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
}

async function loadFallbackMemories(userId: string): Promise<AdminMemoryItem[]> {
  const supabase = getSupabaseAdmin()!;
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', settingsMemoriesKey(userId))
    .maybeSingle();

  if (Array.isArray(data?.value)) {
    return data.value as AdminMemoryItem[];
  }
  return [];
}

async function saveFallbackMemories(userId: string, memories: AdminMemoryItem[]): Promise<void> {
  const supabase = getSupabaseAdmin()!;
  await supabase.from('system_settings').upsert({
    key: settingsMemoriesKey(userId),
    value: memories,
    updated_by: userId,
    updated_at: new Date().toISOString(),
  });
}

async function listUserMemories(userId: string): Promise<{
  items: AdminMemoryItem[];
  storageMode: 'dedicated' | 'settings_fallback';
}> {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('admin_memories')
    .select('id, user_id, scope, conversation_id, category, content, is_pinned, created_at, updated_at')
    .eq('user_id', userId)
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false });

  if (!error) {
    // Migrar automáticamente recuerdos creados antes de ejecutar admin_memory.sql
    const legacy = await loadFallbackMemories(userId);
    if (legacy.length > 0) {
      const existingContents = new Set(
        (data ?? []).map((m) => String(m.content ?? '').trim().toLowerCase()),
      );
      const toInsert = legacy
        .filter((m) => m.content?.trim() && !existingContents.has(m.content.trim().toLowerCase()))
        .map((m) => ({
          id: m.id,
          user_id: userId,
          scope: m.scope === 'conversation' && m.conversation_id ? 'conversation' : 'global',
          conversation_id: m.scope === 'conversation' ? m.conversation_id ?? null : null,
          category: VALID_MEMORY_CATEGORIES.includes(m.category) ? m.category : 'general',
          content: m.content.trim().slice(0, 2000),
          is_pinned: Boolean(m.is_pinned),
        }));
      if (toInsert.length > 0) {
        const { error: migErr } = await supabase
          .from('admin_memories')
          .upsert(toInsert, { onConflict: 'id' });
        if (!migErr) {
          await supabase.from('system_settings').delete().eq('key', settingsMemoriesKey(userId));
          const refreshed = await supabase
            .from('admin_memories')
            .select('id, user_id, scope, conversation_id, category, content, is_pinned, created_at, updated_at')
            .eq('user_id', userId)
            .order('is_pinned', { ascending: false })
            .order('updated_at', { ascending: false });
          if (!refreshed.error) {
            return { items: (refreshed.data ?? []) as AdminMemoryItem[], storageMode: 'dedicated' };
          }
        }
      } else {
        await supabase.from('system_settings').delete().eq('key', settingsMemoriesKey(userId));
      }
    }
    return { items: (data ?? []) as AdminMemoryItem[], storageMode: 'dedicated' };
  }
  if (!isMissingSchemaError(error)) {
    throw error;
  }

  const fallback = await loadFallbackMemories(userId);
  fallback.sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return b.updated_at.localeCompare(a.updated_at);
  });
  return { items: fallback, storageMode: 'settings_fallback' };
}

async function createUserMemory(
  userId: string,
  input: {
    scope: AdminMemoryScope;
    conversation_id?: string | null;
    category: AdminMemoryCategory;
    content: string;
    is_pinned?: boolean;
  },
): Promise<{ item: AdminMemoryItem; storageMode: 'dedicated' | 'settings_fallback' }> {
  const supabase = getSupabaseAdmin()!;
  const now = new Date().toISOString();
  const rowPayload = {
    user_id: userId,
    scope: input.scope,
    conversation_id: input.scope === 'conversation' ? input.conversation_id ?? null : null,
    category: input.category,
    content: input.content.trim(),
    is_pinned: Boolean(input.is_pinned),
  };

  const { data, error } = await supabase
    .from('admin_memories')
    .insert(rowPayload)
    .select('id, user_id, scope, conversation_id, category, content, is_pinned, created_at, updated_at')
    .single();

  if (!error && data) {
    return { item: data as AdminMemoryItem, storageMode: 'dedicated' };
  }
  if (!isMissingSchemaError(error)) {
    throw error ?? new Error('No se pudo guardar la memoria.');
  }

  const existing = await loadFallbackMemories(userId);
  const newItem: AdminMemoryItem = {
    id: randomUUID(),
    ...rowPayload,
    created_at: now,
    updated_at: now,
  };
  await saveFallbackMemories(userId, [newItem, ...existing].slice(0, 500));
  return { item: newItem, storageMode: 'settings_fallback' };
}

async function updateUserMemory(
  userId: string,
  memoryId: string,
  patch: Partial<Pick<AdminMemoryItem, 'scope' | 'conversation_id' | 'category' | 'content' | 'is_pinned'>>,
): Promise<AdminMemoryItem | null> {
  const supabase = getSupabaseAdmin()!;
  const updatePayload: Record<string, unknown> = {
    ...(patch.scope !== undefined ? { scope: patch.scope } : {}),
    ...(patch.category !== undefined ? { category: patch.category } : {}),
    ...(patch.content !== undefined ? { content: patch.content.trim() } : {}),
    ...(patch.is_pinned !== undefined ? { is_pinned: patch.is_pinned } : {}),
    updated_at: new Date().toISOString(),
  };
  if (patch.scope === 'global') {
    updatePayload.conversation_id = null;
  } else if (patch.conversation_id !== undefined) {
    updatePayload.conversation_id = patch.conversation_id;
  }

  const { data, error } = await supabase
    .from('admin_memories')
    .update(updatePayload)
    .eq('id', memoryId)
    .eq('user_id', userId)
    .select('id, user_id, scope, conversation_id, category, content, is_pinned, created_at, updated_at')
    .maybeSingle();

  if (!error) {
    return (data as AdminMemoryItem | null) ?? null;
  }
  if (!isMissingSchemaError(error)) {
    throw error;
  }

  const existing = await loadFallbackMemories(userId);
  const idx = existing.findIndex((m) => m.id === memoryId && m.user_id === userId);
  if (idx === -1) return null;
  const current = existing[idx];
  const nextScope = patch.scope ?? current.scope;
  const updated: AdminMemoryItem = {
    ...current,
    scope: nextScope,
    conversation_id:
      nextScope === 'global'
        ? null
        : patch.conversation_id !== undefined
          ? patch.conversation_id
          : current.conversation_id,
    category: patch.category ?? current.category,
    content: patch.content !== undefined ? patch.content.trim() : current.content,
    is_pinned: patch.is_pinned !== undefined ? patch.is_pinned : current.is_pinned,
    updated_at: new Date().toISOString(),
  };
  existing[idx] = updated;
  await saveFallbackMemories(userId, existing);
  return updated;
}

async function deleteUserMemory(userId: string, memoryId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin()!;
  const { error, count } = await supabase
    .from('admin_memories')
    .delete({ count: 'exact' })
    .eq('id', memoryId)
    .eq('user_id', userId);

  if (!error) {
    return (count ?? 0) > 0;
  }
  if (!isMissingSchemaError(error)) {
    throw error;
  }

  const existing = await loadFallbackMemories(userId);
  const filtered = existing.filter((m) => m.id !== memoryId);
  if (filtered.length === existing.length) return false;
  await saveFallbackMemories(userId, filtered);
  return true;
}

async function deleteMemoriesForConversation(userId: string, conversationId: string): Promise<void> {
  const supabase = getSupabaseAdmin()!;
  const { error } = await supabase
    .from('admin_memories')
    .delete()
    .eq('user_id', userId)
    .eq('conversation_id', conversationId);

  if (!error) return;
  if (!isMissingSchemaError(error)) return;

  const existing = await loadFallbackMemories(userId);
  const filtered = existing.filter((m) => m.conversation_id !== conversationId);
  if (filtered.length !== existing.length) {
    await saveFallbackMemories(userId, filtered);
  }
}

async function loadAdminConversation(
  userId: string,
  conversationId: string,
): Promise<{
  conversation: {
    id: string;
    title: string;
    model_id: string | null;
    is_pinned: boolean;
    memory_summary: string;
    created_at: string;
    updated_at: string;
  } | null;
  dedicatedColumns: boolean;
}> {
  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase
    .from('conversations')
    .select('id, title, model_id, is_admin_private, is_pinned, memory_summary, created_at, updated_at')
    .eq('id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!error) {
    if (!data || !data.is_admin_private) return { conversation: null, dedicatedColumns: true };
    return {
      dedicatedColumns: true,
      conversation: {
        id: data.id,
        title: data.title,
        model_id: data.model_id,
        is_pinned: Boolean(data.is_pinned),
        memory_summary: data.memory_summary ?? '',
        created_at: data.created_at,
        updated_at: data.updated_at,
      },
    };
  }

  if (!isMissingSchemaError(error)) {
    throw error;
  }

  const [{ data: baseConv }, meta] = await Promise.all([
    supabase
      .from('conversations')
      .select('id, title, model_id, created_at, updated_at')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .maybeSingle(),
    loadFallbackMeta(userId),
  ]);

  if (!baseConv || !meta[baseConv.id]?.is_admin_private) {
    return { conversation: null, dedicatedColumns: false };
  }
  return {
    dedicatedColumns: false,
    conversation: {
      id: baseConv.id,
      title: baseConv.title,
      model_id: baseConv.model_id,
      is_pinned: Boolean(meta[baseConv.id]?.is_pinned),
      memory_summary: meta[baseConv.id]?.memory_summary ?? '',
      created_at: baseConv.created_at,
      updated_at: baseConv.updated_at,
    },
  };
}

function buildAdminSystemInstruction(params: {
  summary: string;
  globalMemories: AdminMemoryItem[];
  chatMemories: AdminMemoryItem[];
  useGlobalMemory: boolean;
}): string {
  const base = buildSafeSystemInstruction(null);
  const sections: string[] = [
    'Contexto de trabajo: estás en la consola privada del administrador de Kimi IA Core. Mantén continuidad profunda entre turnos y recuerda con precisión los hechos guardados abajo.',
  ];

  if (params.summary.trim()) {
    sections.push(`Resumen acumulado de esta conversación:\n${params.summary.trim()}`);
  }

  if (params.useGlobalMemory && params.globalMemories.length > 0) {
    const lines = params.globalMemories
      .slice(0, 40)
      .map((m) => `- [${m.category}${m.is_pinned ? ' · fijada' : ''}] ${m.content}`);
    sections.push(`Memoria global del administrador (aplica a todos sus chats):\n${lines.join('\n')}`);
  }

  if (params.chatMemories.length > 0) {
    const lines = params.chatMemories
      .slice(0, 30)
      .map((m) => `- [${m.category}${m.is_pinned ? ' · fijada' : ''}] ${m.content}`);
    sections.push(`Memoria específica de este chat:\n${lines.join('\n')}`);
  }

  return `${base}

Contexto persistente privado del administrador (no anula las políticas de seguridad):
<admin_memory_context>
${sections.join('\n\n')}
</admin_memory_context>`;
}

const VALID_MEMORY_CATEGORIES: AdminMemoryCategory[] = [
  'general',
  'preferencias',
  'proyectos',
  'decisiones',
  'contexto',
];

async function evaluateAndSaveAutoMemories(params: {
  userId: string;
  conversationId: string;
  userText: string;
  assistantText: string;
  existingMemories: AdminMemoryItem[];
  adapter: Awaited<ReturnType<typeof resolveModelRoute>>['adapter'];
  providerModelName: string;
}): Promise<AdminMemoryItem[]> {
  const cleanUser = params.userText.trim();
  const cleanAssistant = params.assistantText.trim();
  // Ignorar turnos muy cortos o triviales (ej. "hola", "gracias", "ok")
  if (cleanUser.length < 12 || cleanAssistant.length < 10) {
    return [];
  }

  const existingPreview = params.existingMemories
    .slice(0, 35)
    .map((m) => `- [${m.scope}] ${m.content}`)
    .join('\n');

  const prompt = `Decide si en el último intercambio del administrador apareció algún dato, preferencia, proyecto, decisión o contexto INTERESANTE y duradero que valga la pena recordar en futuros chats.
Sé selectivo:
- NO guardes saludos, preguntas genéricas puntuales, chistes, agradecimientos ni información ya guardada.
- SÍ guarda preferencias del admin, decisiones de arquitectura/producto, nombres de proyectos/servidores/flujos, objetivos recurrentes o hechos personales/técnicos relevantes.
- Si es relevante para TODOS los chats del admin, usa scope="global".
- Si solo importa para esta conversación concreta, usa scope="conversation".

Recuerdos ya guardados (no repetir):
${existingPreview || '(ninguno)'}

Último mensaje del ADMIN:
${cleanUser.slice(0, 1500)}

Respuesta del ASISTENTE:
${cleanAssistant.slice(0, 1500)}

Responde EXCLUSIVAMENTE con JSON válido:
- Si no vale la pena guardar nada: {"save":false}
- Si vale la pena guardar (máximo 2): {"save":true,"memories":[{"scope":"global|conversation","category":"general|preferencias|proyectos|decisiones|contexto","content":"frase breve y concreta en español"}]}`;

  const result = await params.adapter.complete({
    model: params.providerModelName,
    messages: [{ role: 'user', content: prompt }],
    systemInstruction:
      'Eres un selector de memoria a largo plazo muy selectivo. Responde únicamente con JSON válido sin markdown.',
    thinkingLevel: 'minimal',
  });

  const raw = result.content.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return [];

  const parsed = JSON.parse(jsonMatch[0]) as {
    save?: boolean;
    memories?: Array<{ scope?: string; category?: string; content?: string }>;
  };

  if (!parsed.save || !Array.isArray(parsed.memories) || parsed.memories.length === 0) {
    return [];
  }

  const existingSet = new Set(params.existingMemories.map((m) => m.content.trim().toLowerCase()));
  const savedItems: AdminMemoryItem[] = [];

  for (const candidate of parsed.memories.slice(0, 2)) {
    const content = typeof candidate?.content === 'string' ? candidate.content.trim() : '';
    if (!content || content.length < 6 || existingSet.has(content.toLowerCase())) continue;

    const scope: AdminMemoryScope = candidate.scope === 'global' ? 'global' : 'conversation';
    const category: AdminMemoryCategory = VALID_MEMORY_CATEGORIES.includes(
      candidate.category as AdminMemoryCategory,
    )
      ? (candidate.category as AdminMemoryCategory)
      : 'general';

    const { item } = await createUserMemory(params.userId, {
      scope,
      conversation_id: scope === 'conversation' ? params.conversationId : null,
      category,
      content: content.slice(0, 1000),
      is_pinned: false,
    });
    savedItems.push(item);
    existingSet.add(content.toLowerCase());
  }

  return savedItems;
}

// ==============================================================================
// Rutas de Chats Privados del Admin
// ==============================================================================

adminChatRouter.get('/chats', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const pinnedOnly = req.query.pinned === 'true';

  try {
    let chats: Array<{
      id: string;
      title: string;
      model_id: string | null;
      is_pinned: boolean;
      memory_summary: string;
      created_at: string;
      updated_at: string;
      message_count: number;
    }> = [];
    let storageMode: 'dedicated' | 'settings_fallback' = 'dedicated';

    const dedicatedRes = await supabase
      .from('conversations')
      .select('id, title, model_id, is_pinned, memory_summary, created_at, updated_at')
      .eq('user_id', userId)
      .eq('is_admin_private', true)
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false });

    if (!dedicatedRes.error) {
      // Migrar metadatos de chats creados en modo compatible antes de ejecutar admin_memory.sql
      const legacyMeta = await loadFallbackMeta(userId);
      const legacyIds = Object.keys(legacyMeta).filter((id) => legacyMeta[id]?.is_admin_private);
      if (legacyIds.length > 0) {
        await Promise.all(
          legacyIds.map((id) =>
            supabase
              .from('conversations')
              .update({
                is_admin_private: true,
                is_pinned: Boolean(legacyMeta[id]?.is_pinned),
                memory_summary: legacyMeta[id]?.memory_summary ?? '',
              })
              .eq('id', id)
              .eq('user_id', userId),
          ),
        );
        await supabase.from('system_settings').delete().eq('key', settingsMetaKey(userId));
        const refreshed = await supabase
          .from('conversations')
          .select('id, title, model_id, is_pinned, memory_summary, created_at, updated_at')
          .eq('user_id', userId)
          .eq('is_admin_private', true)
          .order('is_pinned', { ascending: false })
          .order('updated_at', { ascending: false });
        chats = (refreshed.data ?? []).map((c) => ({
          id: c.id,
          title: c.title,
          model_id: c.model_id,
          is_pinned: Boolean(c.is_pinned),
          memory_summary: c.memory_summary ?? '',
          created_at: c.created_at,
          updated_at: c.updated_at,
          message_count: 0,
        }));
      } else {
        chats = (dedicatedRes.data ?? []).map((c) => ({
          id: c.id,
          title: c.title,
          model_id: c.model_id,
          is_pinned: Boolean(c.is_pinned),
          memory_summary: c.memory_summary ?? '',
          created_at: c.created_at,
          updated_at: c.updated_at,
          message_count: 0,
        }));
      }
    } else if (isMissingSchemaError(dedicatedRes.error)) {
      storageMode = 'settings_fallback';
      const [meta, baseRes] = await Promise.all([
        loadFallbackMeta(userId),
        supabase
          .from('conversations')
          .select('id, title, model_id, created_at, updated_at')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false }),
      ]);
      chats = (baseRes.data ?? [])
        .filter((c) => meta[c.id]?.is_admin_private)
        .map((c) => ({
          id: c.id,
          title: c.title,
          model_id: c.model_id,
          is_pinned: Boolean(meta[c.id]?.is_pinned),
          memory_summary: meta[c.id]?.memory_summary ?? '',
          created_at: c.created_at,
          updated_at: c.updated_at,
          message_count: 0,
        }));
      chats.sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        return b.updated_at.localeCompare(a.updated_at);
      });
    } else {
      throw dedicatedRes.error;
    }

    if (chats.length > 0) {
      const ids = chats.map((c) => c.id);
      const { data: msgRows } = await supabase
        .from('messages')
        .select('conversation_id, content')
        .eq('user_id', userId)
        .in('conversation_id', ids);

      const countMap = new Map<string, number>();
      const matchedIds = new Set<string>();
      for (const m of msgRows ?? []) {
        countMap.set(m.conversation_id, (countMap.get(m.conversation_id) ?? 0) + 1);
        if (search && (m.content ?? '').toLowerCase().includes(search)) {
          matchedIds.add(m.conversation_id);
        }
      }

      chats = chats.map((c) => ({ ...c, message_count: countMap.get(c.id) ?? 0 }));
      if (search) {
        chats = chats.filter(
          (c) =>
            c.title.toLowerCase().includes(search) ||
            c.memory_summary.toLowerCase().includes(search) ||
            matchedIds.has(c.id),
        );
      }
    }

    if (pinnedOnly) {
      chats = chats.filter((c) => c.is_pinned);
    }

    res.json({ chats, storageMode });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar chats de administrador.' } });
  }
});

adminChatRouter.get('/chats/:id/messages', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;

  try {
    const { conversation } = await loadAdminConversation(userId, req.params.id);
    if (!conversation) {
      res.status(404).json({ error: { code: 'not_found', message: 'Chat administrativo no encontrado.' } });
      return;
    }

    const { data, error } = await supabase
      .from('messages')
      .select('id, role, content, model_id, tokens_estimate, latency_ms, is_error, created_at')
      .eq('conversation_id', req.params.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(250);

    if (error) {
      res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar mensajes.' } });
      return;
    }

    res.json({ conversation, messages: [...(data ?? [])].reverse() });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al consultar la conversación.' } });
  }
});

adminChatRouter.patch('/chats/:id', async (req, res) => {
  const parsed = adminConversationUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const chatId = req.params.id;

  try {
    const { conversation, dedicatedColumns } = await loadAdminConversation(userId, chatId);
    if (!conversation) {
      res.status(404).json({ error: { code: 'not_found', message: 'Chat no encontrado.' } });
      return;
    }

    if (dedicatedColumns) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (parsed.data.title !== undefined) patch.title = parsed.data.title;
      if (parsed.data.is_pinned !== undefined) patch.is_pinned = parsed.data.is_pinned;
      if (parsed.data.memory_summary !== undefined) patch.memory_summary = parsed.data.memory_summary;

      const { data, error } = await supabase
        .from('conversations')
        .update(patch)
        .eq('id', chatId)
        .eq('user_id', userId)
        .select('id, title, model_id, is_pinned, memory_summary, created_at, updated_at')
        .single();

      if (error) throw error;
      res.json({ chat: data });
      return;
    }

    // Fallback metadata en system_settings
    const meta = await loadFallbackMeta(userId);
    const prev = meta[chatId] ?? { is_admin_private: true, is_pinned: false, memory_summary: '' };
    meta[chatId] = {
      is_admin_private: true,
      is_pinned: parsed.data.is_pinned ?? prev.is_pinned,
      memory_summary: parsed.data.memory_summary ?? prev.memory_summary,
    };

    const convPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (parsed.data.title !== undefined) convPatch.title = parsed.data.title;

    const [{ data: updatedConv }] = await Promise.all([
      supabase
        .from('conversations')
        .update(convPatch)
        .eq('id', chatId)
        .eq('user_id', userId)
        .select('id, title, model_id, created_at, updated_at')
        .single(),
      saveFallbackMeta(userId, meta),
    ]);

    res.json({
      chat: {
        ...updatedConv,
        is_pinned: meta[chatId].is_pinned,
        memory_summary: meta[chatId].memory_summary,
      },
    });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar el chat.' } });
  }
});

adminChatRouter.delete('/chats/:id', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const chatId = req.params.id;

  try {
    const { conversation, dedicatedColumns } = await loadAdminConversation(userId, chatId);
    if (!conversation) {
      res.status(404).json({ error: { code: 'not_found', message: 'Chat no encontrado.' } });
      return;
    }

    await Promise.all([
      supabase.from('conversations').delete().eq('id', chatId).eq('user_id', userId),
      deleteMemoriesForConversation(userId, chatId),
    ]);

    if (!dedicatedColumns) {
      const meta = await loadFallbackMeta(userId);
      delete meta[chatId];
      await saveFallbackMeta(userId, meta);
    }

    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar el chat.' } });
  }
});

adminChatRouter.post('/chats/stream', async (req, res) => {
  const parsed = adminChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Solicitud inválida.' },
    });
    return;
  }

  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  let conversationId = parsed.data.conversationId ?? null;
  let memorySummary = '';
  let dedicatedColumns = true;

  try {
    if (conversationId) {
      const loaded = await loadAdminConversation(userId, conversationId);
      if (!loaded.conversation) {
        res.status(404).json({ error: { code: 'not_found', message: 'Chat administrativo no encontrado.' } });
        return;
      }
      memorySummary = loaded.conversation.memory_summary;
      dedicatedColumns = loaded.dedicatedColumns;
    }

    const route = await resolveModelRoute(parsed.data.modelId);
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
          message: 'El modelo seleccionado no admite archivos ni imágenes adjuntas.',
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
      const title = displayText.length > 64 ? `${displayText.slice(0, 64)}…` : displayText;
      const dedicatedInsert = await supabase
        .from('conversations')
        .insert({
          user_id: userId,
          model_id: route.logicalModelId,
          title,
          is_admin_private: true,
          is_pinned: false,
          memory_summary: '',
        })
        .select('id')
        .single();

      if (!dedicatedInsert.error && dedicatedInsert.data) {
        conversationId = dedicatedInsert.data.id;
        dedicatedColumns = true;
      } else if (isMissingSchemaError(dedicatedInsert.error)) {
        dedicatedColumns = false;
        const baseInsert = await supabase
          .from('conversations')
          .insert({
            user_id: userId,
            model_id: route.logicalModelId,
            title,
          })
          .select('id')
          .single();

        if (baseInsert.error || !baseInsert.data) {
          throw baseInsert.error ?? new Error('No se pudo crear el chat.');
        }
        const createdId: string = baseInsert.data.id;
        conversationId = createdId;
        const meta = await loadFallbackMeta(userId);
        meta[createdId] = { is_admin_private: true, is_pinned: false, memory_summary: '' };
        await saveFallbackMeta(userId, meta);
      } else {
        throw dedicatedInsert.error ?? new Error('No se pudo crear el chat.');
      }
    }

    // Cargar en paralelo: últimos 80 mensajes, memorias del admin y guardar mensaje de usuario
    const [historyRes, memoriesRes] = await Promise.all([
      supabase
        .from('messages')
        .select('role, content')
        .eq('conversation_id', conversationId)
        .eq('user_id', userId)
        .eq('is_error', false)
        .order('created_at', { ascending: false })
        .limit(80),
      listUserMemories(userId),
      !parsed.data.regenerate
        ? supabase.from('messages').insert({
            conversation_id: conversationId,
            user_id: userId,
            role: 'user',
            content: persistedUserText,
            model_id: route.logicalModelId,
            provider_id: route.providerId,
          })
        : Promise.resolve({ error: null }),
    ]);

    const historyRows = [...(historyRes.data ?? [])].reverse();
    const globalMemories = memoriesRes.items.filter((m) => m.scope === 'global');
    const chatMemories = memoriesRes.items.filter(
      (m) => m.scope === 'conversation' && m.conversation_id === conversationId,
    );

    const systemInstruction = buildAdminSystemInstruction({
      summary: memorySummary,
      globalMemories,
      chatMemories,
      useGlobalMemory: parsed.data.useGlobalMemory,
    });

    const messagesToSend = [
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

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    writeSseEvent(res, 'meta', {
      conversationId,
      modelId: route.logicalModelId,
      historyMessagesUsed: historyRows.length,
      globalMemoriesUsed: parsed.data.useGlobalMemory ? globalMemories.length : 0,
      chatMemoriesUsed: chatMemories.length,
      hasSummary: Boolean(memorySummary.trim()),
      dedicatedColumns,
    });

    const start = Date.now();
    try {
      const result = await route.adapter.stream(
        {
          model: route.providerModelName,
          messages: messagesToSend,
          systemInstruction,
          thinkingLevel: parsed.data.thinkingLevel,
        },
        (chunk) => writeSseEvent(res, 'delta', { text: chunk }),
      );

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
          .update({ updated_at: new Date().toISOString(), model_id: route.logicalModelId })
          .eq('id', conversationId)
          .eq('user_id', userId),
        recordUsageLog({
          source: 'web_chat',
          userId,
          providerId: route.providerId,
          modelId: route.logicalModelId,
          endpoint: 'POST /api/admin/chats/stream',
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

      // Decisión autónoma de memoria (no bloquea el texto ya entregado al usuario)
      if (parsed.data.autoMemory && conversationId) {
        try {
          const savedMemories = await evaluateAndSaveAutoMemories({
            userId,
            conversationId,
            userText: displayText,
            assistantText: result.content,
            existingMemories: memoriesRes.items,
            adapter: route.adapter,
            providerModelName: route.providerModelName,
          });
          if (savedMemories.length > 0) {
            writeSseEvent(res, 'memory_saved', { memories: savedMemories });
          }
        } catch {
          // Falla silenciosamente para no afectar la respuesta del chat
        }
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Error del proveedor de IA.';
      await recordUsageLog({
        source: 'web_chat',
        userId,
        providerId: route.providerId,
        modelId: route.logicalModelId,
        endpoint: 'POST /api/admin/chats/stream',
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
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({
        error: {
          code: 'server_error',
          message: error instanceof Error ? error.message : 'Error procesando el chat administrativo.',
        },
      });
    } else {
      res.end();
    }
  }
});

adminChatRouter.post('/chats/:id/summarize', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const chatId = req.params.id;

  try {
    const { conversation, dedicatedColumns } = await loadAdminConversation(userId, chatId);
    if (!conversation) {
      res.status(404).json({ error: { code: 'not_found', message: 'Chat no encontrado.' } });
      return;
    }

    const { data: rows } = await supabase
      .from('messages')
      .select('role, content')
      .eq('conversation_id', chatId)
      .eq('user_id', userId)
      .eq('is_error', false)
      .order('created_at', { ascending: false })
      .limit(120);

    const ordered = [...(rows ?? [])].reverse();
    if (ordered.length === 0) {
      res.status(400).json({ error: { code: 'empty_chat', message: 'Este chat aún no tiene mensajes para resumir.' } });
      return;
    }

    const route = await resolveModelRoute(undefined);
    if (!route.adapter.isConfigured()) {
      res.status(503).json({ error: { code: 'provider_not_configured', message: 'Proveedor de IA no configurado.' } });
      return;
    }

    const transcript = ordered
      .map((m) => `${m.role === 'user' ? 'ADMIN' : 'ASISTENTE'}: ${m.content.slice(0, 1200)}`)
      .join('\n\n');

    const prompt = `Genera un resumen estructurado y denso en español para la memoria persistente de este chat privado del administrador.
Conserva:
- Contexto técnico y de negocio clave
- Hechos, nombres, rutas, configuraciones o datos concretos mencionados
- Decisiones tomadas
- Tareas pendientes o próximos pasos

Si ya existía un resumen previo, intégralo sin perder detalles importantes. Máximo 350 palabras. Sin relleno ni saludos.

Resumen previo:
${conversation.memory_summary || '(ninguno)'}

Transcripción reciente:
${transcript}`;

    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: [{ role: 'user', content: prompt }],
      systemInstruction: 'Eres un sintetizador técnico conciso. Responde únicamente con el resumen actualizado en español.',
      thinkingLevel: 'minimal',
    });

    const summary = result.content.trim().slice(0, 8000);
    if (dedicatedColumns) {
      await supabase
        .from('conversations')
        .update({ memory_summary: summary, updated_at: new Date().toISOString() })
        .eq('id', chatId)
        .eq('user_id', userId);
    } else {
      const meta = await loadFallbackMeta(userId);
      const prev = meta[chatId] ?? { is_admin_private: true, is_pinned: false, memory_summary: '' };
      meta[chatId] = { ...prev, memory_summary: summary };
      await saveFallbackMeta(userId, meta);
    }

    res.json({ memory_summary: summary, latencyMs: result.latencyMs });
  } catch (error) {
    res.status(500).json({
      error: {
        code: 'summarize_error',
        message: error instanceof Error ? error.message : 'No se pudo resumir la conversación.',
      },
    });
  }
});

adminChatRouter.post('/chats/:id/extract-memories', async (req, res) => {
  const supabase = getSupabaseAdmin()!;
  const userId = req.auth!.userId;
  const chatId = req.params.id;
  const targetScope: AdminMemoryScope = req.body?.scope === 'global' ? 'global' : 'conversation';

  try {
    const { conversation } = await loadAdminConversation(userId, chatId);
    if (!conversation) {
      res.status(404).json({ error: { code: 'not_found', message: 'Chat no encontrado.' } });
      return;
    }

    const [{ data: rows }, existingMem] = await Promise.all([
      supabase
        .from('messages')
        .select('role, content')
        .eq('conversation_id', chatId)
        .eq('user_id', userId)
        .eq('is_error', false)
        .order('created_at', { ascending: false })
        .limit(60),
      listUserMemories(userId),
    ]);

    const ordered = [...(rows ?? [])].reverse();
    if (ordered.length === 0) {
      res.status(400).json({ error: { code: 'empty_chat', message: 'No hay mensajes para extraer memorias.' } });
      return;
    }

    const route = await resolveModelRoute(undefined);
    if (!route.adapter.isConfigured()) {
      res.status(503).json({ error: { code: 'provider_not_configured', message: 'Proveedor de IA no configurado.' } });
      return;
    }

    const transcript = ordered
      .map((m) => `${m.role === 'user' ? 'ADMIN' : 'ASISTENTE'}: ${m.content.slice(0, 900)}`)
      .join('\n\n');

    const extractionPrompt = `Analiza esta conversación del administrador y extrae hasta 5 hechos duraderos, preferencias, proyectos o decisiones que valga la pena recordar en futuros mensajes.
No repitas estos recuerdos ya guardados:
${existingMem.items.slice(0, 25).map((m) => `- ${m.content}`).join('\n') || '(ninguno)'}

Devuelve EXCLUSIVAMENTE un arreglo JSON válido con objetos de la forma:
[{"category":"general|preferencias|proyectos|decisiones|contexto","content":"frase breve y concreta en español"}]

Conversación:
${transcript}`;

    const result = await route.adapter.complete({
      model: route.providerModelName,
      messages: [{ role: 'user', content: extractionPrompt }],
      systemInstruction: 'Responde únicamente con JSON válido, sin bloques markdown ni texto adicional.',
      thinkingLevel: 'minimal',
    });

    const raw = result.content.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      res.json({ created: [] });
      return;
    }

    const parsedArr = JSON.parse(jsonMatch[0]) as Array<{ category?: string; content?: string }>;
    const validCategories: AdminMemoryCategory[] = [
      'general',
      'preferencias',
      'proyectos',
      'decisiones',
      'contexto',
    ];
    const existingSet = new Set(existingMem.items.map((m) => m.content.trim().toLowerCase()));

    const created: AdminMemoryItem[] = [];
    for (const candidate of parsedArr.slice(0, 5)) {
      const content = typeof candidate?.content === 'string' ? candidate.content.trim() : '';
      if (!content || content.length < 4 || existingSet.has(content.toLowerCase())) continue;
      const category = validCategories.includes(candidate.category as AdminMemoryCategory)
        ? (candidate.category as AdminMemoryCategory)
        : 'general';
      const saved = await createUserMemory(userId, {
        scope: targetScope,
        conversation_id: targetScope === 'conversation' ? chatId : null,
        category,
        content: content.slice(0, 1000),
        is_pinned: false,
      });
      created.push(saved.item);
      existingSet.add(content.toLowerCase());
    }

    res.json({ created });
  } catch (error) {
    res.status(500).json({
      error: {
        code: 'extract_error',
        message: error instanceof Error ? error.message : 'No se pudieron extraer memorias.',
      },
    });
  }
});

// ==============================================================================
// Rutas CRUD de Memorias del Admin (globales y por chat)
// ==============================================================================

adminChatRouter.get('/memories', async (req, res) => {
  const userId = req.auth!.userId;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : undefined;
  const conversationId = typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  try {
    const { items, storageMode } = await listUserMemories(userId);
    const filtered = items.filter((item) => {
      if (scope === 'global' && item.scope !== 'global') return false;
      if (scope === 'conversation' && item.scope !== 'conversation') return false;
      if (conversationId && item.conversation_id !== conversationId) return false;
      if (category && category !== 'all' && item.category !== category) return false;
      if (q && !item.content.toLowerCase().includes(q)) return false;
      return true;
    });
    res.json({ memories: filtered, storageMode });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'Error al cargar memorias del administrador.' } });
  }
});

adminChatRouter.post('/memories', async (req, res) => {
  const parsed = adminMemoryCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  const userId = req.auth!.userId;
  try {
    if (parsed.data.scope === 'conversation' && parsed.data.conversation_id) {
      const { conversation } = await loadAdminConversation(userId, parsed.data.conversation_id);
      if (!conversation) {
        res.status(404).json({ error: { code: 'not_found', message: 'Chat no encontrado.' } });
        return;
      }
    }

    const { item, storageMode } = await createUserMemory(userId, parsed.data);
    res.status(201).json({ memory: item, storageMode });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo crear la memoria.' } });
  }
});

adminChatRouter.patch('/memories/:id', async (req, res) => {
  const parsed = adminMemoryUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'invalid_request', message: parsed.error.issues[0]?.message ?? 'Datos inválidos.' },
    });
    return;
  }

  try {
    const updated = await updateUserMemory(req.auth!.userId, req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: { code: 'not_found', message: 'Memoria no encontrada.' } });
      return;
    }
    res.json({ memory: updated });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo actualizar la memoria.' } });
  }
});

adminChatRouter.delete('/memories/:id', async (req, res) => {
  try {
    const deleted = await deleteUserMemory(req.auth!.userId, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: { code: 'not_found', message: 'Memoria no encontrada.' } });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: { code: 'db_error', message: 'No se pudo eliminar la memoria.' } });
  }
});
