import {
  Brain,
  Check,
  Copy,
  FileText,
  Globe,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from 'react';
import { apiRequest, streamSsePost } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { MarkdownContent } from '../../components/ui/MarkdownContent';
import { Modal } from '../../components/ui/Modal';

type MemoryScope = 'global' | 'conversation';
type MemoryCategory = 'general' | 'preferencias' | 'proyectos' | 'decisiones' | 'contexto';
type ThinkingOption = 'minimal' | 'low' | 'high';

interface AdminChatItem {
  id: string;
  title: string;
  model_id: string | null;
  is_pinned: boolean;
  memory_summary: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

interface AdminMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  model_id?: string | null;
  tokens_estimate?: number;
  latency_ms?: number;
  is_error?: boolean;
  created_at?: string;
  attachments?: AttachmentPreview[];
  autoSavedMemories?: AdminMemoryItem[];
}

interface AdminMemoryItem {
  id: string;
  scope: MemoryScope;
  conversation_id: string | null;
  category: MemoryCategory;
  content: string;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

interface AttachmentPreview {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'audio' | 'video' | 'text';
  data: string;
  sizeBytes: number;
  previewUrl?: string;
}

interface PublicModel {
  id: string;
  name: string;
  status: string;
  is_default?: boolean;
}

interface AdminChatPageProps {
  mode: 'admin-chat' | 'admin-memory';
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const CATEGORIES: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'general', label: 'General' },
  { value: 'preferencias', label: 'Preferencias' },
  { value: 'proyectos', label: 'Proyectos' },
  { value: 'decisiones', label: 'Decisiones' },
  { value: 'contexto', label: 'Contexto' },
];

const THINKING_OPTIONS: Array<{ value: ThinkingOption; label: string; hint: string }> = [
  { value: 'minimal', label: 'Rápido', hint: 'Mínima latencia' },
  { value: 'low', label: 'Equilibrado', hint: 'Rápido y preciso' },
  { value: 'high', label: 'Profundo', hint: 'Mayor razonamiento' },
];

const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function readFileAsAttachment(file: File): Promise<AttachmentPreview> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error(`"${file.name}" supera el límite de 5 MB.`));
      return;
    }
    const mime = file.type || 'application/octet-stream';
    const isImage = mime.startsWith('image/');
    const isPdf = mime === 'application/pdf';
    const isText =
      mime.startsWith('text/') ||
      /\.(txt|md|json|csv|ts|tsx|js|jsx|py|sql|yml|yaml|xml|html|css)$/i.test(file.name);

    if (!isImage && !isPdf && !isText) {
      reject(new Error(`Tipo no compatible: ${file.name}. Usa imágenes, PDF o texto/código.`));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}.`));

    if (isText && !isPdf) {
      reader.onload = () => {
        resolve({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          mimeType: mime || 'text/plain',
          kind: 'text',
          data: String(reader.result ?? '').slice(0, 200_000),
          sizeBytes: file.size,
        });
      };
      reader.readAsText(file);
      return;
    }

    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      resolve({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        mimeType: mime,
        kind: isImage ? 'image' : 'document',
        data: base64,
        sizeBytes: file.size,
        previewUrl: isImage ? dataUrl : undefined,
      });
    };
    reader.readAsDataURL(file);
  });
}

function formatRelativeDate(iso: string): string {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'ahora';
  if (diffMin < 60) return `hace ${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `hace ${diffH}h`;
  return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

export function AdminChatPage({ mode, onNotify }: AdminChatPageProps) {
  const { accessToken } = useAuth();

  // Estado compartido
  const [chats, setChats] = useState<AdminChatItem[]>([]);
  const [memories, setMemories] = useState<AdminMemoryItem[]>([]);
  const [storageMode, setStorageMode] = useState<'dedicated' | 'settings_fallback'>('dedicated');
  const [models, setModels] = useState<PublicModel[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingMemories, setLoadingMemories] = useState(true);

  // Estado Admin Chat
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('kimi-core-general');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingOption>('low');
  const [useGlobalMemory, setUseGlobalMemory] = useState(true);
  const [autoMemory, setAutoMemory] = useState(true);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentPreview[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pinned'>('all');
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(true);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState('');
  const [savingSummary, setSavingSummary] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [quickMemoryText, setQuickMemoryText] = useState('');
  const [quickMemoryScope, setQuickMemoryScope] = useState<MemoryScope>('conversation');
  const [quickMemoryCategory, setQuickMemoryCategory] = useState<MemoryCategory>('general');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastContextInfo, setLastContextInfo] = useState<{
    history: number;
    global: number;
    chat: number;
    hasSummary: boolean;
  } | null>(null);

  // Modal guardar mensaje en memoria
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveModalContent, setSaveModalContent] = useState('');
  const [saveModalScope, setSaveModalScope] = useState<MemoryScope>('global');
  const [saveModalCategory, setSaveModalCategory] = useState<MemoryCategory>('general');
  const [savingMemory, setSavingMemory] = useState(false);

  // Filtros vista admin-memory
  const [memSearch, setMemSearch] = useState('');
  const [memScopeFilter, setMemScopeFilter] = useState<'all' | MemoryScope>('all');
  const [memCategoryFilter, setMemCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemScope, setNewMemScope] = useState<MemoryScope>('global');
  const [newMemConvId, setNewMemConvId] = useState<string>('');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('general');
  const [newMemPinned, setNewMemPinned] = useState(false);
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadModels = useCallback(async () => {
    try {
      const res = await apiRequest<{ models: PublicModel[] }>('/api/models');
      const avail = (res.models ?? []).filter((m) => m.status !== 'roadmap');
      if (avail.length > 0) {
        setModels(avail);
        const def = avail.find((m) => m.is_default) ?? avail[0];
        setSelectedModelId((prev) => (avail.some((m) => m.id === prev) ? prev : def.id));
      }
    } catch {
      // Mantiene selección por defecto
    }
  }, []);

  const loadChats = useCallback(
    async (query = historySearch, filter = historyFilter) => {
      if (!accessToken) return;
      setLoadingChats(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set('q', query.trim());
        if (filter === 'pinned') params.set('pinned', 'true');
        const res = await apiRequest<{
          chats: AdminChatItem[];
          storageMode: 'dedicated' | 'settings_fallback';
        }>(`/api/admin/chats?${params.toString()}`, { token: accessToken });
        setChats(res.chats ?? []);
        setStorageMode(res.storageMode ?? 'dedicated');
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'No se pudieron cargar los chats.');
      } finally {
        setLoadingChats(false);
      }
    },
    [accessToken, historySearch, historyFilter, onNotify],
  );

  const loadMemories = useCallback(async () => {
    if (!accessToken) return;
    setLoadingMemories(true);
    try {
      const res = await apiRequest<{
        memories: AdminMemoryItem[];
        storageMode: 'dedicated' | 'settings_fallback';
      }>('/api/admin/memories', { token: accessToken });
      setMemories(res.memories ?? []);
      setStorageMode(res.storageMode ?? 'dedicated');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudieron cargar las memorias.');
    } finally {
      setLoadingMemories(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadChats(historySearch, historyFilter);
    }, 180);
    return () => clearTimeout(timer);
  }, [historySearch, historyFilter, loadChats]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId],
  );

  useEffect(() => {
    setSummaryDraft(activeChat?.memory_summary ?? '');
  }, [activeChat?.id, activeChat?.memory_summary]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streaming]);

  const openChat = async (chatId: string) => {
    if (!accessToken) return;
    setActiveChatId(chatId);
    setShowHistoryMobile(false);
    setLoadingMessages(true);
    setLastContextInfo(null);
    try {
      const res = await apiRequest<{ conversation: AdminChatItem; messages: AdminMessage[] }>(
        `/api/admin/chats/${chatId}/messages`,
        { token: accessToken },
      );
      setMessages(res.messages ?? []);
      setSummaryDraft(res.conversation?.memory_summary ?? '');
      if (res.conversation?.model_id) {
        setSelectedModelId(res.conversation.model_id);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Error al abrir la conversación.');
    } finally {
      setLoadingMessages(false);
    }
  };

  const startNewChat = () => {
    setActiveChatId(null);
    setMessages([]);
    setSummaryDraft('');
    setLastContextInfo(null);
    setShowHistoryMobile(false);
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (attachments.length + list.length > MAX_ATTACHMENTS) {
      onNotify('error', `Máximo ${MAX_ATTACHMENTS} archivos por mensaje.`);
      return;
    }
    try {
      const parsed = await Promise.all(list.map(readFileAsAttachment));
      setAttachments((prev) => [...prev, ...parsed].slice(0, MAX_ATTACHMENTS));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo adjuntar el archivo.');
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      void handleFilesSelected(items);
    }
  };

  const handleSend = async () => {
    if (!accessToken || streaming) return;
    const text = input.trim();
    if (!text && attachments.length === 0) return;

    const currentAttachments = [...attachments];
    const userMsg: AdminMessage = {
      id: `local_u_${Date.now()}`,
      role: 'user',
      content: text || `Analiza los archivos adjuntos (${currentAttachments.map((a) => a.name).join(', ')}).`,
      attachments: currentAttachments,
      created_at: new Date().toISOString(),
    };
    const assistantMsgId = `local_a_${Date.now()}`;
    const placeholderAssistant: AdminMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      model_id: selectedModelId,
      created_at: new Date().toISOString(),
    };

    setInput('');
    setAttachments([]);
    setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
    setStreaming(true);

    let resolvedConvId = activeChatId;
    try {
      await streamSsePost(
        '/api/admin/chats/stream',
        {
          conversationId: activeChatId,
          modelId: selectedModelId,
          message: text,
          thinkingLevel,
          useGlobalMemory,
          autoMemory,
          attachments: currentAttachments.map(({ name, mimeType, kind, data, sizeBytes }) => ({
            name,
            mimeType,
            kind,
            data,
            sizeBytes,
          })),
        },
        accessToken,
        {
          onMeta: (meta) => {
            if (meta.conversationId) {
              resolvedConvId = meta.conversationId;
              setActiveChatId(meta.conversationId);
            }
            setLastContextInfo({
              history: meta.historyMessagesUsed ?? 0,
              global: meta.globalMemoriesUsed ?? 0,
              chat: meta.chatMemoriesUsed ?? 0,
              hasSummary: Boolean(meta.hasSummary),
            });
          },
          onDelta: (chunk) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m,
              ),
            );
          },
          onDone: (info) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      tokens_estimate: info.tokensEstimate,
                      latency_ms: info.latencyMs,
                    }
                  : m,
              ),
            );
          },
          onMemorySaved: (payload) => {
            const added = payload.memories as unknown as AdminMemoryItem[];
            if (added.length > 0) {
              setMemories((prev) => [...added, ...prev]);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, autoSavedMemories: added } : m,
                ),
              );
              onNotify(
                'info',
                added.length === 1
                  ? 'La IA guardó un recuerdo que consideró importante.'
                  : `La IA guardó ${added.length} recuerdos nuevos.`,
              );
            }
          },
          onError: (message) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: message, is_error: true } : m,
              ),
            );
            onNotify('error', message);
          },
        },
      );
      if (resolvedConvId) {
        void loadChats();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar la respuesta.';
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? { ...m, content: msg, is_error: true } : m)),
      );
      onNotify('error', msg);
    } finally {
      setStreaming(false);
    }
  };

  const togglePinChat = async (chat: AdminChatItem) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/chats/${chat.id}`, {
        method: 'PATCH',
        token: accessToken,
        body: { is_pinned: !chat.is_pinned },
      });
      await loadChats();
    } catch {
      onNotify('error', 'No se pudo fijar el chat.');
    }
  };

  const commitRename = async (chatId: string) => {
    if (!accessToken || !renameValue.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      await apiRequest(`/api/admin/chats/${chatId}`, {
        method: 'PATCH',
        token: accessToken,
        body: { title: renameValue.trim() },
      });
      setRenamingId(null);
      await loadChats();
    } catch {
      onNotify('error', 'No se pudo renombrar el chat.');
    }
  };

  const deleteChat = async (chatId: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/chats/${chatId}`, { method: 'DELETE', token: accessToken });
      if (activeChatId === chatId) startNewChat();
      await Promise.all([loadChats(), loadMemories()]);
      onNotify('success', 'Chat eliminado.');
    } catch {
      onNotify('error', 'No se pudo eliminar el chat.');
    }
  };

  const handleSaveSummary = async () => {
    if (!accessToken || !activeChatId) return;
    setSavingSummary(true);
    try {
      await apiRequest(`/api/admin/chats/${activeChatId}`, {
        method: 'PATCH',
        token: accessToken,
        body: { memory_summary: summaryDraft },
      });
      await loadChats();
      onNotify('success', 'Resumen guardado.');
    } catch {
      onNotify('error', 'No se pudo guardar el resumen.');
    } finally {
      setSavingSummary(false);
    }
  };

  const handleAutoSummarize = async () => {
    if (!accessToken || !activeChatId || summarizing) return;
    setSummarizing(true);
    try {
      const res = await apiRequest<{ memory_summary: string }>(
        `/api/admin/chats/${activeChatId}/summarize`,
        { method: 'POST', token: accessToken },
      );
      setSummaryDraft(res.memory_summary);
      await loadChats();
      onNotify('success', 'Resumen actualizado con IA.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo resumir el chat.');
    } finally {
      setSummarizing(false);
    }
  };

  const handleExtractMemories = async (scope: MemoryScope) => {
    if (!accessToken || !activeChatId || extracting) return;
    setExtracting(true);
    try {
      const res = await apiRequest<{ created: AdminMemoryItem[] }>(
        `/api/admin/chats/${activeChatId}/extract-memories`,
        { method: 'POST', token: accessToken, body: { scope } },
      );
      await loadMemories();
      const count = res.created?.length ?? 0;
      onNotify(
        'success',
        count > 0
          ? `Se guardaron ${count} recuerdos nuevos.`
          : 'No se encontraron recuerdos nuevos por agregar.',
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudieron extraer recuerdos.');
    } finally {
      setExtracting(false);
    }
  };

  const handleCreateMemory = async (payload: {
    scope: MemoryScope;
    conversation_id?: string | null;
    category: MemoryCategory;
    content: string;
    is_pinned?: boolean;
  }) => {
    if (!accessToken || !payload.content.trim()) return false;
    setSavingMemory(true);
    try {
      await apiRequest('/api/admin/memories', {
        method: 'POST',
        token: accessToken,
        body: payload,
      });
      await loadMemories();
      onNotify('success', 'Memoria guardada.');
      return true;
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo guardar la memoria.');
      return false;
    } finally {
      setSavingMemory(false);
    }
  };

  const handleToggleMemoryPin = async (mem: AdminMemoryItem) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/memories/${mem.id}`, {
        method: 'PATCH',
        token: accessToken,
        body: { is_pinned: !mem.is_pinned },
      });
      await loadMemories();
    } catch {
      onNotify('error', 'No se pudo actualizar la memoria.');
    }
  };

  const handleUpdateMemoryContent = async (memId: string, content: string) => {
    if (!accessToken || !content.trim()) return;
    try {
      await apiRequest(`/api/admin/memories/${memId}`, {
        method: 'PATCH',
        token: accessToken,
        body: { content: content.trim() },
      });
      setEditingMemId(null);
      await loadMemories();
      onNotify('success', 'Memoria actualizada.');
    } catch {
      onNotify('error', 'No se pudo editar la memoria.');
    }
  };

  const handleDeleteMemory = async (memId: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/memories/${memId}`, {
        method: 'DELETE',
        token: accessToken,
      });
      await loadMemories();
    } catch {
      onNotify('error', 'No se pudo eliminar la memoria.');
    }
  };

  const globalMemories = useMemo(
    () => memories.filter((m) => m.scope === 'global'),
    [memories],
  );
  const currentChatMemories = useMemo(
    () =>
      activeChatId
        ? memories.filter((m) => m.scope === 'conversation' && m.conversation_id === activeChatId)
        : [],
    [memories, activeChatId],
  );
  const filteredMemories = useMemo(
    () =>
      memories.filter((m) => {
        if (memScopeFilter !== 'all' && m.scope !== memScopeFilter) return false;
        if (memCategoryFilter !== 'all' && m.category !== memCategoryFilter) return false;
        if (memSearch.trim() && !m.content.toLowerCase().includes(memSearch.trim().toLowerCase())) {
          return false;
        }
        return true;
      }),
    [memories, memScopeFilter, memCategoryFilter, memSearch],
  );

  // ============================================================================
  // Vista dedicada: Memoria del Admin
  // ============================================================================
  if (mode === 'admin-memory') {
    const pinnedCount = memories.filter((m) => m.is_pinned).length;
    const chatScopedCount = memories.filter((m) => m.scope === 'conversation').length;
    const chatTitleMap = new Map(chats.map((c) => [c.id, c.title]));

    return (
      <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Memoria del Admin
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Hechos, preferencias y decisiones persistentes para tus chats privados en Supabase.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadMemories()}
            >
              Actualizar
            </Button>
          </div>

          {storageMode === 'settings_fallback' && (
            <div className="rounded-lg border border-[#2A2216] bg-[#16120C] px-4 py-3 text-xs text-[#D6B98C]">
              Guardando en modo compatible sobre <span className="font-mono">system_settings</span> en Supabase.
              Opcional: ejecuta <span className="font-mono">supabase/admin_memory.sql</span> cuando quieras
              pasar a la tabla dedicada <span className="font-mono">admin_memories</span>.
            </div>
          )}

          {/* KPIs compactos */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Total memorias', value: memories.length },
              { label: 'Globales', value: globalMemories.length },
              { label: 'Por chat', value: chatScopedCount },
              { label: 'Fijadas', value: pinnedCount },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-[#242424] bg-[#121212] p-4"
              >
                <p className="text-xs text-[#A3A3A3]">{kpi.label}</p>
                <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {/* Creador de nueva memoria */}
          <div className="rounded-xl border border-[#242424] bg-[#121212] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-[#F5F5F5]">
              <Brain className="w-4 h-4 text-[#E53935]" />
              <span>Agregar nuevo recuerdo</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={newMemScope}
                onChange={(e) => setNewMemScope(e.target.value as MemoryScope)}
                className="rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5] focus:outline-none focus:border-[#404040]"
              >
                <option value="global">Global (todos mis chats)</option>
                <option value="conversation">Específico de un chat</option>
              </select>

              <select
                value={newMemCategory}
                onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
                className="rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5] focus:outline-none focus:border-[#404040]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    Categoría: {c.label}
                  </option>
                ))}
              </select>

              {newMemScope === 'conversation' ? (
                <select
                  value={newMemConvId}
                  onChange={(e) => setNewMemConvId(e.target.value)}
                  className="rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5] focus:outline-none focus:border-[#404040]"
                >
                  <option value="">Selecciona un chat...</option>
                  {chats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              ) : (
                <label className="flex items-center gap-2 text-xs text-[#A3A3A3] px-2">
                  <input
                    type="checkbox"
                    checked={newMemPinned}
                    onChange={(e) => setNewMemPinned(e.target.checked)}
                    className="accent-[#E53935]"
                  />
                  Fijar como prioridad alta
                </label>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <textarea
                rows={2}
                value={newMemContent}
                onChange={(e) => setNewMemContent(e.target.value)}
                placeholder="Ej. Prefiero respuestas directas en español y código TypeScript modular sin OpenAI."
                className="flex-1 rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none focus:border-[#404040] resize-none"
              />
              <Button
                variant="primary"
                disabled={
                  savingMemory ||
                  !newMemContent.trim() ||
                  (newMemScope === 'conversation' && !newMemConvId)
                }
                icon={<Plus className="w-4 h-4" />}
                onClick={async () => {
                  const ok = await handleCreateMemory({
                    scope: newMemScope,
                    conversation_id: newMemScope === 'conversation' ? newMemConvId : null,
                    category: newMemCategory,
                    content: newMemContent,
                    is_pinned: newMemPinned,
                  });
                  if (ok) {
                    setNewMemContent('');
                    setNewMemPinned(false);
                  }
                }}
                className="self-end sm:self-auto"
              >
                {savingMemory ? 'Guardando...' : 'Guardar'}
              </Button>
            </div>
          </div>

          {/* Filtros */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={memSearch}
                onChange={(e) => setMemSearch(e.target.value)}
                placeholder="Buscar en memorias..."
                className="w-full rounded-lg bg-[#121212] border border-[#242424] pl-9 pr-3 py-2 text-sm text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none focus:border-[#404040]"
              />
            </div>
            <div className="flex gap-1.5 rounded-lg bg-[#121212] border border-[#242424] p-1">
              {([
                ['all', 'Todas'],
                ['global', 'Globales'],
                ['conversation', 'Por chat'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setMemScopeFilter(val)}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    memScopeFilter === val
                      ? 'bg-[#242424] text-[#F5F5F5]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <select
              value={memCategoryFilter}
              onChange={(e) => setMemCategoryFilter(e.target.value as 'all' | MemoryCategory)}
              className="rounded-lg bg-[#121212] border border-[#242424] px-3 py-2 text-xs text-[#F5F5F5] focus:outline-none"
            >
              <option value="all">Todas las categorías</option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {/* Lista de memorias */}
          {loadingMemories ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-[#121212] border border-[#242424] animate-pulse" />
              ))}
            </div>
          ) : filteredMemories.length === 0 ? (
            <EmptyState
              icon={<Brain className="w-5 h-5" />}
              title="Sin memorias registradas"
              description="Guarda preferencias o hechos arriba, o usa el botón 'Guardar memoria' directamente en cualquier mensaje de Admin Chat."
            />
          ) : (
            <div className="space-y-2">
              {filteredMemories.map((mem) => (
                <div
                  key={mem.id}
                  className="rounded-xl border border-[#242424] bg-[#121212] p-4 flex items-start justify-between gap-4"
                >
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#A3A3A3]">
                      <span className="inline-flex items-center gap-1 font-mono text-[#F5F5F5]">
                        {mem.scope === 'global' ? (
                          <Globe className="w-3 h-3 text-[#E53935]" />
                        ) : (
                          <MessageSquare className="w-3 h-3 text-[#A3A3A3]" />
                        )}
                        {mem.scope === 'global'
                          ? 'Global'
                          : chatTitleMap.get(mem.conversation_id ?? '') ?? 'Chat privado'}
                      </span>
                      <span className="text-[#404040]">·</span>
                      <span className="capitalize">{mem.category}</span>
                      <span className="text-[#404040]">·</span>
                      <span>{formatRelativeDate(mem.updated_at)}</span>
                    </div>

                    {editingMemId === mem.id ? (
                      <div className="flex gap-2 pt-1">
                        <input
                          value={editingMemText}
                          onChange={(e) => setEditingMemText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleUpdateMemoryContent(mem.id, editingMemText);
                          }}
                          className="flex-1 rounded-md bg-[#0D0D0D] border border-[#333333] px-2.5 py-1.5 text-sm text-[#F5F5F5]"
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void handleUpdateMemoryContent(mem.id, editingMemText)}
                        >
                          Guardar
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setEditingMemId(null)}>
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <p className="text-sm text-[#F5F5F5] leading-relaxed whitespace-pre-wrap">
                        {mem.content}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleMemoryPin(mem)}
                      title={mem.is_pinned ? 'Desfijar' : 'Fijar'}
                      className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                        mem.is_pinned
                          ? 'text-[#E53935] bg-[#1D1212]'
                          : 'text-[#737373] hover:text-[#F5F5F5] hover:bg-[#1C1C1C]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMemId(mem.id);
                        setEditingMemText(mem.content);
                      }}
                      title="Editar"
                      className="p-1.5 rounded-md text-[#737373] hover:text-[#F5F5F5] hover:bg-[#1C1C1C] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMemory(mem.id)}
                      title="Eliminar"
                      className="p-1.5 rounded-md text-[#737373] hover:text-[#F87171] hover:bg-[#241313] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // Vista principal: Admin Chat privado con memoria profunda
  // ============================================================================
  const historyPanel = (
    <div className="flex flex-col h-full bg-[#0E0E0E] border-r border-[#242424]">
      <div className="p-3 border-b border-[#242424] space-y-2.5 shrink-0">
        <Button
          variant="primary"
          size="sm"
          className="w-full"
          icon={<Plus className="w-3.5 h-3.5" />}
          onClick={startNewChat}
        >
          Nuevo chat admin
        </Button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#737373] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Buscar chats o mensajes..."
            className="w-full rounded-md bg-[#151515] border border-[#242424] pl-8 pr-2.5 py-1.5 text-xs text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none focus:border-[#404040]"
          />
        </div>

        <div className="flex gap-1">
          {([
            ['all', 'Todos'],
            ['pinned', 'Fijados'],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setHistoryFilter(val)}
              className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                historyFilter === val
                  ? 'bg-[#222222] text-[#F5F5F5]'
                  : 'text-[#737373] hover:text-[#A3A3A3]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loadingChats ? (
          <div className="space-y-1.5 p-1">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-[#151515] animate-pulse" />
            ))}
          </div>
        ) : chats.length === 0 ? (
          <p className="text-xs text-[#737373] text-center px-3 py-8">
            Sin chats privados todavía. Inicia una conversación a la derecha.
          </p>
        ) : (
          chats.map((chat) => {
            const active = chat.id === activeChatId;
            return (
              <div
                key={chat.id}
                className={`group rounded-lg px-2.5 py-2 transition-colors ${
                  active ? 'bg-[#1D1D1D] text-[#F5F5F5]' : 'text-[#A3A3A3] hover:bg-[#151515]'
                }`}
              >
                {renamingId === chat.id ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename(chat.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      className="flex-1 min-w-0 bg-[#0D0D0D] border border-[#333333] rounded px-1.5 py-0.5 text-xs text-[#F5F5F5]"
                    />
                    <button
                      type="button"
                      onClick={() => void commitRename(chat.id)}
                      className="p-1 text-[#E53935] cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void openChat(chat.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium truncate text-current flex items-center gap-1.5">
                        {chat.is_pinned && <Pin className="w-3 h-3 text-[#E53935] shrink-0" />}
                        <span className="truncate">{chat.title}</span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#737373] tabular-nums flex items-center gap-1.5">
                        <span>{chat.message_count} msgs</span>
                        <span>·</span>
                        <span>{formatRelativeDate(chat.updated_at)}</span>
                        {chat.memory_summary?.trim() && (
                          <>
                            <span>·</span>
                            <span className="text-[#E53935]">resumen</span>
                          </>
                        )}
                      </p>
                    </button>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => void togglePinChat(chat)}
                        title={chat.is_pinned ? 'Desfijar' : 'Fijar'}
                        className="p-1 text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(chat.id);
                          setRenameValue(chat.title);
                        }}
                        title="Renombrar"
                        className="p-1 text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteChat(chat.id)}
                        title="Eliminar"
                        className="p-1 text-[#737373] hover:text-[#F87171] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      className="flex h-full w-full overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Panel izquierdo: Historial */}
      <div className="hidden md:block w-[248px] shrink-0 h-full">{historyPanel}</div>

      {showHistoryMobile && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="w-[272px] max-w-[82vw] h-full">{historyPanel}</div>
          <button
            type="button"
            className="flex-1 bg-black/70 cursor-pointer"
            onClick={() => setShowHistoryMobile(false)}
          />
        </div>
      )}

      {/* Área central del chat */}
      <div className="flex-1 flex flex-col min-w-0 h-full bg-[#090909]">
        {/* Barra superior de controles */}
        <div className="px-4 py-2.5 border-b border-[#242424] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#0C0C0C]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setShowHistoryMobile(true)}
              className="md:hidden px-2 py-1 rounded border border-[#242424] text-xs text-[#A3A3A3]"
            >
              Chats
            </button>
            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              className="rounded-md bg-[#151515] border border-[#242424] px-2.5 py-1.5 text-xs text-[#F5F5F5] focus:outline-none"
            >
              {(models.length > 0
                ? models
                : [
                    { id: 'kimi-core-general', name: 'Kimi Core General', status: 'available' },
                    { id: 'kimi-core-fast', name: 'Kimi Core Fast', status: 'available' },
                  ]
              ).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <div className="hidden sm:flex items-center rounded-md bg-[#151515] border border-[#242424] p-0.5">
              {THINKING_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.hint}
                  onClick={() => setThinkingLevel(opt.value)}
                  className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                    thinkingLevel === opt.value
                      ? 'bg-[#262626] text-[#F5F5F5]'
                      : 'text-[#737373] hover:text-[#A3A3A3]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label
              className="inline-flex items-center gap-1.5 text-[11px] text-[#A3A3A3] cursor-pointer select-none"
              title="Permite que la IA decida guardar automáticamente datos interesantes de cada turno"
            >
              <input
                type="checkbox"
                checked={autoMemory}
                onChange={(e) => setAutoMemory(e.target.checked)}
                className="accent-[#E53935]"
              />
              <span className="hidden md:inline">Auto-memoria</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#A3A3A3] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useGlobalMemory}
                onChange={(e) => setUseGlobalMemory(e.target.checked)}
                className="accent-[#E53935]"
              />
              <span className="hidden sm:inline">Memoria global</span>
              <span className="font-mono tabular-nums text-[#F5F5F5]">({globalMemories.length})</span>
            </label>

            <button
              type="button"
              onClick={() => setShowMemoryDrawer((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                showMemoryDrawer
                  ? 'border-[#3B2020] bg-[#1C1212] text-[#F5F5F5]'
                  : 'border-[#242424] bg-[#151515] text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              <Brain className="w-3.5 h-3.5 text-[#E53935]" />
              <span>Memoria</span>
            </button>
          </div>
        </div>

        {/* Mensajes */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
          {loadingMessages ? (
            <div className="max-w-3xl mx-auto space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-20 rounded-xl bg-[#121212] animate-pulse" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto px-4">
              <div className="w-11 h-11 rounded-xl bg-[#151515] border border-[#242424] flex items-center justify-center mb-4">
                <Brain className="w-5 h-5 text-[#E53935]" />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#F5F5F5]">
                Chat privado del Administrador
              </h2>
              <p className="mt-2 text-sm text-[#A3A3A3] leading-relaxed">
                Mantiene hasta <span className="text-[#F5F5F5] tabular-nums">80</span> mensajes recientes,
                resumen acumulado y tus memorias globales ({globalMemories.length}) en Supabase.
              </p>
              <p className="mt-2 text-xs text-[#737373]">
                Usa <span className="text-[#A3A3A3]">Rápido</span> para mínima latencia o{' '}
                <span className="text-[#A3A3A3]">Profundo</span> para análisis complejos.
              </p>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`rounded-xl px-4 py-3 text-sm leading-relaxed max-w-[92%] ${
                      msg.role === 'user'
                        ? 'bg-[#1C1C1C] border border-[#2A2A2A] text-[#F5F5F5]'
                        : msg.is_error
                          ? 'bg-[#1E1111] border border-[#4B2121] text-[#FCA5A5]'
                          : 'bg-transparent text-[#F5F5F5] w-full px-0'
                    }`}
                  >
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-2">
                        {msg.attachments.map((att) =>
                          att.previewUrl ? (
                            <img
                              key={att.id}
                              src={att.previewUrl}
                              alt={att.name}
                              className="w-24 h-24 object-cover rounded-lg border border-[#333333]"
                            />
                          ) : (
                            <div
                              key={att.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#121212] border border-[#2A2A2A] text-[11px] text-[#A3A3A3]"
                            >
                              <FileText className="w-3 h-3" />
                              <span className="truncate max-w-[140px]">{att.name}</span>
                            </div>
                          ),
                        )}
                      </div>
                    )}

                    {msg.role === 'assistant' ? (
                      msg.content ? (
                        <MarkdownContent content={msg.content} />
                      ) : (
                        <span className="text-xs text-[#737373] animate-pulse">Pensando...</span>
                      )
                    ) : (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    )}
                  </div>

                  {!msg.is_error && msg.content && (
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-[#737373]">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(msg.content);
                          setCopiedId(msg.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[#F5F5F5] cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-[#E53935]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copiar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSaveModalContent(msg.content.slice(0, 1200));
                          setSaveModalScope(activeChatId ? 'conversation' : 'global');
                          setSaveModalCategory('general');
                          setSaveModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[#F5F5F5] cursor-pointer"
                      >
                        <Brain className="w-3 h-3" />
                        <span>Guardar memoria</span>
                      </button>

                      {msg.latency_ms ? (
                        <span className="tabular-nums font-mono">{msg.latency_ms} ms</span>
                      ) : null}
                      {msg.tokens_estimate ? (
                        <span className="tabular-nums font-mono">~{msg.tokens_estimate} tok</span>
                      ) : null}
                    </div>
                  )}

                  {msg.autoSavedMemories && msg.autoSavedMemories.length > 0 && (
                    <div className="mt-2 space-y-1.5 max-w-[92%]">
                      {msg.autoSavedMemories.map((saved) => (
                        <div
                          key={saved.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[#2C2020] bg-[#141010] px-3 py-1.5 text-[11px] text-[#D4D4D4]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Sparkles className="w-3 h-3 text-[#E53935] shrink-0" />
                            <span className="text-[#A3A3A3] shrink-0">
                              Guardado ({saved.scope === 'global' ? 'global' : 'este chat'}):
                            </span>
                            <span className="truncate text-[#F5F5F5]">{saved.content}</span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await handleDeleteMemory(saved.id);
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id
                                    ? {
                                        ...m,
                                        autoSavedMemories: (m.autoSavedMemories ?? []).filter(
                                          (item) => item.id !== saved.id,
                                        ),
                                      }
                                    : m,
                                ),
                              );
                            }}
                            className="text-[#A3A3A3] hover:text-[#F87171] shrink-0 cursor-pointer"
                          >
                            Deshacer
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-[#1C1C1C] bg-[#090909] shrink-0">
          <div className="max-w-3xl mx-auto space-y-2">
            {lastContextInfo && (
              <div className="text-[11px] text-[#737373] tabular-nums flex flex-wrap items-center gap-2">
                <span>
                  Contexto enviado: <strong className="text-[#A3A3A3]">{lastContextInfo.history}</strong> msgs previos
                </span>
                <span>·</span>
                <span>
                  <strong className="text-[#A3A3A3]">{lastContextInfo.global}</strong> memorias globales
                </span>
                <span>·</span>
                <span>
                  <strong className="text-[#A3A3A3]">{lastContextInfo.chat}</strong> de chat
                </span>
                {lastContextInfo.hasSummary && (
                  <>
                    <span>·</span>
                    <span className="text-[#E53935]">resumen activo</span>
                  </>
                )}
              </div>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative group rounded-lg border border-[#2A2A2A] bg-[#151515] p-1.5 flex items-center gap-2"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-9 h-9 object-cover rounded"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-[#A3A3A3]" />
                    )}
                    <span className="text-[11px] text-[#F5F5F5] truncate max-w-[120px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="p-0.5 text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div
              className={`rounded-xl border bg-[#121212] p-2.5 flex items-end gap-2 transition-colors ${
                dragging ? 'border-[#E53935]' : 'border-[#242424] focus-within:border-[#3A3A3A]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,application/pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.sql,.yml,.yaml"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Adjuntar imágenes, PDF o archivos de texto"
                className="p-2 rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1E1E1E] cursor-pointer shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Escribe en tu consola privada del Admin (Shift+Enter para nueva línea)..."
                className="flex-1 bg-transparent text-sm text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none resize-none max-h-36 py-1.5"
              />

              <Button
                variant="primary"
                size="sm"
                disabled={streaming || (!input.trim() && attachments.length === 0)}
                icon={<Send className="w-3.5 h-3.5" />}
                onClick={() => void handleSend()}
              >
                {streaming ? 'Enviando...' : 'Enviar'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Panel derecho: Memoria y Resumen */}
      {showMemoryDrawer && (
        <aside className="hidden xl:flex flex-col w-[300px] shrink-0 h-full border-l border-[#242424] bg-[#0E0E0E]">
          <div className="px-4 py-3 border-b border-[#242424] flex items-center justify-between shrink-0">
            <span className="text-xs font-semibold text-[#F5F5F5] flex items-center gap-1.5">
              <Brain className="w-3.5 h-3.5 text-[#E53935]" />
              Contexto y Memoria
            </span>
            <button
              type="button"
              onClick={() => setShowMemoryDrawer(false)}
              className="p-1 text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* Resumen persistente */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                  Resumen de este chat
                </p>
                {activeChatId && (
                  <button
                    type="button"
                    disabled={summarizing}
                    onClick={() => void handleAutoSummarize()}
                    className="inline-flex items-center gap-1 text-[11px] text-[#E53935] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    {summarizing ? 'Resumiendo...' : 'Resumir'}
                  </button>
                )}
              </div>
              <textarea
                rows={4}
                disabled={!activeChatId}
                value={summaryDraft}
                onChange={(e) => setSummaryDraft(e.target.value)}
                placeholder={
                  activeChatId
                    ? 'Aún sin resumen. Pulsa "Resumir" para comprimir la conversación.'
                    : 'Abre o inicia un chat para ver su resumen.'
                }
                className="w-full rounded-lg bg-[#151515] border border-[#242424] px-2.5 py-2 text-xs text-[#F5F5F5] placeholder:text-[#666666] focus:outline-none focus:border-[#404040] resize-none disabled:opacity-60"
              />
              {activeChatId && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={savingSummary}
                  onClick={() => void handleSaveSummary()}
                >
                  {savingSummary ? 'Guardando...' : 'Guardar resumen'}
                </Button>
              )}
            </div>

            {/* Agregar rápido */}
            <div className="space-y-2 pt-3 border-t border-[#1F1F1F]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Agregar recuerdo rápido
              </p>
              <div className="flex gap-1.5">
                <select
                  value={quickMemoryScope}
                  onChange={(e) => setQuickMemoryScope(e.target.value as MemoryScope)}
                  className="flex-1 rounded bg-[#151515] border border-[#242424] px-2 py-1 text-[11px] text-[#F5F5F5]"
                >
                  <option value="global">Global</option>
                  <option value="conversation" disabled={!activeChatId}>
                    Este chat
                  </option>
                </select>
                <select
                  value={quickMemoryCategory}
                  onChange={(e) => setQuickMemoryCategory(e.target.value as MemoryCategory)}
                  className="flex-1 rounded bg-[#151515] border border-[#242424] px-2 py-1 text-[11px] text-[#F5F5F5]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                value={quickMemoryText}
                onChange={(e) => setQuickMemoryText(e.target.value)}
                placeholder="Hecho o preferencia a recordar..."
                className="w-full rounded-lg bg-[#151515] border border-[#242424] px-2.5 py-1.5 text-xs text-[#F5F5F5] placeholder:text-[#666666] resize-none focus:outline-none"
              />
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={savingMemory || !quickMemoryText.trim()}
                onClick={async () => {
                  const targetScope =
                    quickMemoryScope === 'conversation' && activeChatId ? 'conversation' : 'global';
                  const ok = await handleCreateMemory({
                    scope: targetScope,
                    conversation_id: targetScope === 'conversation' ? activeChatId : null,
                    category: quickMemoryCategory,
                    content: quickMemoryText,
                  });
                  if (ok) setQuickMemoryText('');
                }}
              >
                Guardar en memoria
              </Button>
            </div>

            {/* Memoria de este chat */}
            {activeChatId && (
              <div className="space-y-2 pt-3 border-t border-[#1F1F1F]">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                    Este chat ({currentChatMemories.length})
                  </p>
                  <button
                    type="button"
                    disabled={extracting}
                    onClick={() => void handleExtractMemories('conversation')}
                    className="inline-flex items-center gap-1 text-[11px] text-[#E53935] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    {extracting ? 'Extrayendo...' : 'Extraer'}
                  </button>
                </div>
                {currentChatMemories.length === 0 ? (
                  <p className="text-[11px] text-[#666666]">Sin recuerdos exclusivos de este chat.</p>
                ) : (
                  <div className="space-y-1.5">
                    {currentChatMemories.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-lg bg-[#151515] border border-[#242424] p-2.5 text-xs text-[#E5E5E5] flex items-start justify-between gap-2"
                      >
                        <p className="leading-snug">{m.content}</p>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMemory(m.id)}
                          className="text-[#737373] hover:text-[#F87171] shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Memoria global */}
            <div className="space-y-2 pt-3 border-t border-[#1F1F1F]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737373]">
                Global del Admin ({globalMemories.length})
              </p>
              {globalMemories.length === 0 ? (
                <p className="text-[11px] text-[#666666]">
                  Agrega preferencias globales para que se recuerden en todos tus chats.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {globalMemories.slice(0, 12).map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg bg-[#151515] border border-[#242424] p-2.5 text-xs text-[#E5E5E5] flex items-start justify-between gap-2"
                    >
                      <p className="leading-snug">{m.content}</p>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory(m.id)}
                        className="text-[#737373] hover:text-[#F87171] shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Modal: Guardar mensaje en memoria */}
      <Modal
        open={saveModalOpen}
        onClose={() => setSaveModalOpen(false)}
        title="Guardar en memoria del Admin"
        description="Elige si quieres recordar esto en todos tus chats o solo en esta conversación."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">Alcance</label>
              <select
                value={saveModalScope}
                onChange={(e) => setSaveModalScope(e.target.value as MemoryScope)}
                className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
              >
                <option value="global">Global (todos mis chats)</option>
                <option value="conversation" disabled={!activeChatId}>
                  Solo este chat
                </option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A3A3A3] mb-1">Categoría</label>
              <select
                value={saveModalCategory}
                onChange={(e) => setSaveModalCategory(e.target.value as MemoryCategory)}
                className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Contenido a recordar</label>
            <textarea
              rows={4}
              value={saveModalContent}
              onChange={(e) => setSaveModalContent(e.target.value)}
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5] resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSaveModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={savingMemory || !saveModalContent.trim()}
              onClick={async () => {
                const ok = await handleCreateMemory({
                  scope: saveModalScope,
                  conversation_id: saveModalScope === 'conversation' ? activeChatId : null,
                  category: saveModalCategory,
                  content: saveModalContent,
                });
                if (ok) setSaveModalOpen(false);
              }}
            >
              {savingMemory ? 'Guardando...' : 'Guardar memoria'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
