import {
  AlertCircle,
  ArrowUp,
  Bot,
  Check,
  Copy,
  FileText,
  History,
  Image as ImageIcon,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, streamSsePost } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { KimiLogo } from '../../components/ui/KimiLogo';
import { MarkdownContent } from '../../components/ui/MarkdownContent';
import type { ToastVariant } from '../../types';

export interface PublicModelItem {
  id: string;
  name: string;
  category: string;
  description: string;
  context_window: string;
  is_default: boolean;
  status: string;
  supports_images?: boolean;
  supports_files?: boolean;
  capabilities?: string[];
}

export interface AgentItem {
  id: string;
  name: string;
  description: string;
  avatar: string;
  personality: string;
  custom_instructions: string;
  goal: string;
  communication_style: 'Equilibrado' | 'Técnico' | 'Conciso' | 'Didáctico' | 'Creativo';
  default_model_id: string | null;
  created_at?: string;
  updated_at?: string;
}

interface ConversationSummary {
  id: string;
  title: string;
  agent_id: string | null;
  model_id: string | null;
  updated_at: string;
}

interface PendingAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'audio' | 'video' | 'text';
  data: string;
  sizeBytes: number;
  previewUrl?: string;
}

interface MessageRow {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments?: Array<{ name: string; kind: string; previewUrl?: string; mimeType: string }>;
  tokens_estimate?: number;
  latency_ms?: number | null;
  is_error?: boolean;
  created_at?: string;
}

const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const TEXT_EXTENSIONS = /\.(txt|md|csv|json|ts|tsx|js|jsx|py|sql|html|css|xml|ya?ml|log)$/i;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsAttachment(file: File): Promise<PendingAttachment> {
  return new Promise((resolve, reject) => {
    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isAudio = file.type.startsWith('audio/');
    const isVideo = file.type.startsWith('video/');
    const isText =
      file.type.startsWith('text/') ||
      file.type === 'application/json' ||
      TEXT_EXTENSIONS.test(file.name);

    if (!isImage && !isPdf && !isAudio && !isVideo && !isText) {
      reject(new Error(`Formato no soportado: ${file.name}`));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));

    if (isText && !isPdf && !isImage) {
      reader.onload = () => {
        resolve({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          mimeType: file.type || 'text/plain',
          kind: 'text',
          data: String(reader.result ?? '').slice(0, 120000),
          sizeBytes: file.size,
        });
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const commaIdx = result.indexOf(',');
        const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
        resolve({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          mimeType: file.type || (isPdf ? 'application/pdf' : 'application/octet-stream'),
          kind: isImage ? 'image' : isPdf ? 'document' : isAudio ? 'audio' : 'video',
          data: base64,
          sizeBytes: file.size,
          previewUrl: isImage ? result : undefined,
        });
      };
      reader.readAsDataURL(file);
    }
  });
}

interface PublicChatPageProps {
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string | null) => void;
  agents: AgentItem[];
  onGoToAgents: () => void;
  onOpenAuth: () => void;
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}

export function PublicChatPage({
  selectedAgentId,
  onSelectAgent,
  agents,
  onGoToAgents,
  onOpenAuth,
  onNotify,
}: PublicChatPageProps) {
  const { session, accessToken, supabaseConfigured, aiConfigured } = useAuth();
  const isAuthenticated = Boolean(session && accessToken);

  const [models, setModels] = useState<PublicModelItem[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('kimi-core-general');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);

  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? null,
    [agents, selectedAgentId],
  );

  const activeModel = useMemo(() => {
    const id = currentAgent?.default_model_id || selectedModelId;
    return models.find((m) => m.id === id) ?? models[0] ?? null;
  }, [models, currentAgent, selectedModelId]);

  const supportsImages = Boolean(activeModel?.supports_images);
  const supportsFiles = Boolean(activeModel?.supports_files);
  const supportsMultimodal = supportsImages || supportsFiles;

  useEffect(() => {
    apiRequest<{ models: PublicModelItem[] }>('/api/models')
      .then((res) => {
        setModels(res.models);
        const def = res.models.find((m) => m.is_default) ?? res.models[0];
        if (def) setSelectedModelId(def.id);
      })
      .catch(() => undefined);
  }, []);

  const loadConversations = useCallback(async () => {
    if (!isAuthenticated || !accessToken) return;
    try {
      const query = selectedAgentId ? `?agentId=${encodeURIComponent(selectedAgentId)}` : '';
      const res = await apiRequest<{ conversations: ConversationSummary[] }>(
        `/api/conversations${query}`,
        { token: accessToken },
      );
      setConversations(res.conversations);
    } catch {
      // noop
    }
  }, [isAuthenticated, accessToken, selectedAgentId]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const loadMessages = useCallback(
    async (convId: string) => {
      if (!isAuthenticated || !accessToken) return;
      try {
        const res = await apiRequest<{ messages: MessageRow[] }>(
          `/api/conversations/${convId}/messages`,
          { token: accessToken },
        );
        setMessages(res.messages);
      } catch {
        onNotify('Error al cargar la conversación', undefined, 'error');
      }
    },
    [isAuthenticated, accessToken, onNotify],
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (!supportsMultimodal) {
        onNotify('Modelo solo texto', 'El modelo seleccionado no admite imágenes ni archivos.', 'warning');
        return;
      }
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const availableSlots = MAX_ATTACHMENTS - pendingAttachments.length;
      if (availableSlots <= 0) {
        onNotify('Límite alcanzado', `Máximo ${MAX_ATTACHMENTS} archivos por mensaje.`, 'warning');
        return;
      }

      const toAdd: PendingAttachment[] = [];
      for (const file of files.slice(0, availableSlots)) {
        if (file.size > MAX_FILE_BYTES) {
          onNotify('Archivo demasiado grande', `${file.name} supera el límite de 5 MB.`, 'warning');
          continue;
        }
        try {
          const att = await readFileAsAttachment(file);
          if (att.kind === 'image' && !supportsImages) {
            onNotify('Imágenes no soportadas', `El modelo actual no admite imágenes.`, 'warning');
            continue;
          }
          if (att.kind !== 'image' && !supportsFiles) {
            onNotify('Archivos no soportados', `El modelo actual no admite documentos.`, 'warning');
            continue;
          }
          toAdd.push(att);
        } catch (err) {
          onNotify('Archivo no compatible', err instanceof Error ? err.message : undefined, 'warning');
        }
      }

      if (toAdd.length > 0) {
        setPendingAttachments((prev) => [...prev, ...toAdd]);
      }
    },
    [pendingAttachments.length, supportsImages, supportsFiles, supportsMultimodal, onNotify],
  );

  const handleNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
    setPendingAttachments([]);
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  };

  const handleSend = async (promptText: string, regenerateIndex?: number) => {
    const trimmed = promptText.trim();
    const currentAtts = regenerateIndex === undefined ? [...pendingAttachments] : [];
    if ((!trimmed && currentAtts.length === 0) || streaming) return;

    const effectiveText =
      trimmed ||
      `Analiza los archivos adjuntos (${currentAtts.map((a) => a.name).join(', ')}).`;

    const assistantTempId = `tmp-a-${Date.now()}`;
    const isRegen = regenerateIndex !== undefined;

    if (!isRegen) {
      const userTemp: MessageRow = {
        id: `tmp-u-${Date.now()}`,
        role: 'user',
        content: effectiveText,
        attachments: currentAtts.map((a) => ({
          name: a.name,
          kind: a.kind,
          mimeType: a.mimeType,
          previewUrl: a.previewUrl,
        })),
      };
      setMessages((prev) => [
        ...prev,
        userTemp,
        { id: assistantTempId, role: 'assistant', content: '' },
      ]);
      setInput('');
      setPendingAttachments([]);
    } else {
      setMessages((prev) => {
        const next = [...prev];
        next[regenerateIndex] = { id: assistantTempId, role: 'assistant', content: '' };
        return next;
      });
    }

    setStreaming(true);

    const payloadAttachments = currentAtts.map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      kind: a.kind,
      data: a.data,
      sizeBytes: a.sizeBytes,
    }));

    try {
      if (isAuthenticated && accessToken) {
        let nextConvId = activeConversationId;
        await streamSsePost(
          '/api/chat',
          {
            conversationId: activeConversationId,
            agentId: selectedAgentId,
            modelId: currentAgent?.default_model_id || selectedModelId,
            message: effectiveText,
            attachments: payloadAttachments.length > 0 ? payloadAttachments : undefined,
            stream: true,
            regenerate: isRegen,
          },
          accessToken,
          {
            onMeta: (meta) => {
              if (meta.conversationId) {
                nextConvId = meta.conversationId;
                setActiveConversationId(meta.conversationId);
              }
            },
            onDelta: (chunk) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId ? { ...m, content: m.content + chunk } : m,
                ),
              );
            },
            onDone: (info) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        tokens_estimate: info.tokensEstimate,
                        latency_ms: info.latencyMs,
                      }
                    : m,
                ),
              );
              if (nextConvId) {
                loadConversations();
              }
            },
            onError: (errMsg) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId ? { ...m, content: errMsg, is_error: true } : m,
                ),
              );
              onNotify('No se pudo completar la respuesta', errMsg, 'error');
            },
          },
        );
      } else {
        // Vista previa pública directa contra el proveedor real del servidor (sin guardar en BD)
        const historyPayload = [
          ...messages
            .filter((m) => !m.is_error && m.content.trim() && m.id !== assistantTempId)
            .slice(isRegen ? 0 : undefined, isRegen ? regenerateIndex : undefined)
            .map((m) => ({ role: m.role, content: m.content })),
          ...(isRegen
            ? []
            : [
                {
                  role: 'user' as const,
                  content: effectiveText,
                  attachments: payloadAttachments.length > 0 ? payloadAttachments : undefined,
                },
              ]),
        ];

        await streamSsePost(
          '/api/public/preview-chat',
          {
            messages:
              historyPayload.length > 0 ? historyPayload : [{ role: 'user', content: effectiveText }],
            modelId: currentAgent?.default_model_id || selectedModelId,
            agentPersona: currentAgent
              ? {
                  name: currentAgent.name,
                  personality: currentAgent.personality,
                  customInstructions: currentAgent.custom_instructions,
                  goal: currentAgent.goal,
                  communicationStyle: currentAgent.communication_style,
                }
              : undefined,
            stream: true,
          },
          null,
          {
            onDelta: (chunk) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId ? { ...m, content: m.content + chunk } : m,
                ),
              );
            },
            onDone: (info) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId
                    ? {
                        ...m,
                        tokens_estimate: info.tokensEstimate,
                        latency_ms: info.latencyMs,
                      }
                    : m,
                ),
              );
            },
            onError: (errMsg) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantTempId ? { ...m, content: errMsg, is_error: true } : m,
                ),
              );
              onNotify('Error del proveedor', errMsg, 'error');
            },
          },
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error de conexión con el servidor.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId ? { ...m, content: msg, is_error: true } : m,
        ),
      );
      onNotify('Error al enviar', msg, 'error');
    } finally {
      setStreaming(false);
    }
  };

  const handleRegenerate = (index: number) => {
    const prevUser = [...messages]
      .slice(0, index)
      .reverse()
      .find((m) => m.role === 'user');
    if (prevUser) {
      handleSend(prevUser.content, index);
    }
  };

  const handleCopy = async (msg: MessageRow) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      onNotify('Copiado', undefined, 'success');
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      onNotify('No se pudo copiar', undefined, 'warning');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    if (!isAuthenticated || !accessToken) return;
    try {
      await apiRequest(`/api/conversations/${id}`, { method: 'DELETE', token: accessToken });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      onNotify('Conversación eliminada', undefined, 'info');
    } catch {
      onNotify('Error al eliminar', undefined, 'error');
    }
  };

  const sidebar = (
    <div className="flex flex-col h-full bg-[#0D0D0D] border-r border-[#242424]">
      <div className="p-3 border-b border-[#242424] flex items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          icon={<MessageSquarePlus className="w-3.5 h-3.5" />}
          onClick={handleNewChat}
          className="flex-1 justify-center"
        >
          Nuevo chat
        </Button>
        {mobileHistoryOpen && (
          <button
            type="button"
            onClick={() => setMobileHistoryOpen(false)}
            className="p-1.5 rounded-md text-[#A3A3A3] hover:text-[#F5F5F5] lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Selector de agente */}
      <div className="p-3 border-b border-[#242424] space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[#737373]">
          <span>Agente activo</span>
          <button
            type="button"
            onClick={onGoToAgents}
            className="text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
          >
            Gestionar
          </button>
        </div>
        <select
          value={selectedAgentId ?? ''}
          onChange={(e) => {
            onSelectAgent(e.target.value || null);
            setActiveConversationId(null);
            setMessages([]);
          }}
          aria-label="Seleccionar agente"
          className="w-full px-2.5 py-2 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none cursor-pointer"
        >
          <option value="">Kimi IA (General)</option>
          {agents.map((ag) => (
            <option key={ag.id} value={ag.id}>
              {ag.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {!isAuthenticated ? (
          <div className="p-3 m-1 rounded-lg bg-[#151515] border border-[#242424] text-xs text-[#A3A3A3] space-y-2.5 leading-relaxed">
            <p>
              {supabaseConfigured
                ? 'Inicia sesión para guardar tu historial de conversaciones y agentes en tu cuenta.'
                : 'El historial persistente se activará al conectar Supabase en el servidor.'}
            </p>
            <Button variant="secondary" size="sm" onClick={onOpenAuth} className="w-full">
              {supabaseConfigured ? 'Iniciar sesión' : 'Ver estado de acceso'}
            </Button>
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-[#737373]">
            Tus conversaciones aparecerán aquí.
          </p>
        ) : (
          conversations.map((conv) => (
            <div
              key={conv.id}
              className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg transition-colors ${
                activeConversationId === conv.id
                  ? 'bg-[#191919] text-[#F5F5F5]'
                  : 'text-[#A3A3A3] hover:bg-[#151515] hover:text-[#F5F5F5]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveConversationId(conv.id);
                  loadMessages(conv.id);
                  setMobileHistoryOpen(false);
                }}
                className="flex-1 min-w-0 text-left text-xs font-medium truncate cursor-pointer"
              >
                {conv.title}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTargetId(conv.id)}
                aria-label="Eliminar conversación"
                className="p-1 rounded text-[#737373] opacity-0 group-hover:opacity-100 hover:text-[#F87171] transition-opacity cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 bg-[#090909]">
      {historyOpen && <div className="hidden md:block w-[264px] shrink-0 h-full">{sidebar}</div>}

      {mobileHistoryOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex animate-kimi-fade">
          <div className="w-[280px] max-w-[85vw] h-full shrink-0">{sidebar}</div>
          <button
            type="button"
            className="flex-1 bg-black/70 cursor-pointer"
            onClick={() => setMobileHistoryOpen(false)}
            aria-label="Cerrar historial"
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Barra superior minimalista */}
        <div className="h-12 px-4 sm:px-6 border-b border-[#242424] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setHistoryOpen((p) => !p)}
              className="hidden md:inline-flex p-1.5 rounded-md text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#151515] cursor-pointer"
              title="Mostrar u ocultar historial"
            >
              <History className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="md:hidden inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#151515] cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Historial</span>
            </button>

            <div className="flex items-center gap-2 text-xs min-w-0">
              {currentAgent ? (
                <span className="inline-flex items-center gap-1.5 text-[#F5F5F5] font-medium truncate">
                  <Bot className="w-3.5 h-3.5 text-[#E53935] shrink-0" />
                  <span className="truncate">{currentAgent.name}</span>
                </span>
              ) : (
                <span className="font-medium text-[#F5F5F5]">Kimi IA</span>
              )}
              {models.length > 0 && !currentAgent?.default_model_id && (
                <select
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  aria-label="Seleccionar modelo"
                  className="px-2 py-1 rounded-md bg-[#151515] border border-[#242424] text-xs text-[#A3A3A3] focus:outline-none cursor-pointer"
                >
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            icon={<MessageSquarePlus className="w-3.5 h-3.5" />}
            onClick={handleNewChat}
          >
            <span className="hidden sm:inline">Nuevo</span>
          </Button>
        </div>

        {/* Mensajes */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6">
          {messages.length === 0 ? (
            <div className="h-full max-w-2xl mx-auto flex flex-col justify-center py-10">
              <div className="flex items-center gap-3 mb-5">
                {currentAgent ? (
                  <div className="w-10 h-10 rounded-xl bg-[#1A1313] border border-[#E53935]/40 flex items-center justify-center font-display text-base font-semibold text-[#F5F5F5]">
                    {currentAgent.avatar || currentAgent.name.slice(0, 1).toUpperCase()}
                  </div>
                ) : (
                  <KimiLogo size={38} />
                )}
                <div>
                  <p className="font-display text-base font-semibold text-[#F5F5F5]">
                    {currentAgent ? currentAgent.name : 'Kimi IA'}
                  </p>
                  <p className="text-xs text-[#737373]">
                    {currentAgent
                      ? currentAgent.description || `Estilo ${currentAgent.communication_style}`
                      : 'Asistente de inteligencia artificial'}
                  </p>
                </div>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#F5F5F5] tracking-tight text-balance">
                {currentAgent ? `Conversa con ${currentAgent.name}` : '¿En qué te puedo ayudar hoy?'}
              </h2>
              <p className="mt-2 text-sm text-[#A3A3A3] leading-relaxed">
                {aiConfigured
                  ? 'Conectado al motor de inferencia en servidor con respuestas en streaming.'
                  : 'El proveedor de IA aún no está configurado en el servidor.'}
              </p>

              {!isAuthenticated && (
                <div className="mt-6 p-3.5 rounded-lg bg-[#151515] border border-[#242424] text-xs text-[#A3A3A3] leading-relaxed">
                  Estás usando una sesión temporal sin guardar en base de datos. Inicia sesión cuando
                  Supabase esté configurado para conservar tu historial y agentes.
                </div>
              )}
            </div>
          ) : (
            <div className="max-w-3xl mx-auto py-8 space-y-8">
              {messages.map((msg, idx) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex flex-col items-end gap-2">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-2 max-w-[85%]">
                          {msg.attachments.map((att, aIdx) =>
                            att.kind === 'image' && att.previewUrl ? (
                              <img
                                key={`${msg.id}-att-${aIdx}`}
                                src={att.previewUrl}
                                alt={att.name}
                                className="max-h-48 max-w-[240px] rounded-lg border border-[#242424] object-cover"
                              />
                            ) : (
                              <div
                                key={`${msg.id}-att-${aIdx}`}
                                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#151515] border border-[#242424] text-xs text-[#D4D4D4]"
                              >
                                <FileText className="w-3.5 h-3.5 text-[#E53935] shrink-0" />
                                <span className="truncate max-w-[180px]">{att.name}</span>
                              </div>
                            ),
                          )}
                        </div>
                      )}
                      <div className="max-w-[85%] rounded-xl px-4 py-3 bg-[#151515] border border-[#242424] text-[14.5px] text-[#F5F5F5] leading-relaxed whitespace-pre-wrap">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      <KimiLogo size={26} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[#737373] mb-2">
                        <span className="font-medium text-[#F5F5F5]">
                          {currentAgent?.name ?? 'Kimi IA'}
                        </span>
                        {msg.latency_ms ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{msg.latency_ms} ms</span>
                          </>
                        ) : null}
                      </div>

                      {msg.is_error ? (
                        <div className="p-4 rounded-lg bg-[#1E1212] border border-[#4B2121] flex items-start gap-3">
                          <AlertCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-[#FCA5A5]">{msg.content}</p>
                            <button
                              type="button"
                              onClick={() => handleRegenerate(idx)}
                              className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#F5F5F5] hover:text-[#E53935] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Reintentar</span>
                            </button>
                          </div>
                        </div>
                      ) : !msg.content && streaming ? (
                        <div className="flex items-center gap-1.5 py-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#E53935] typing-dot-1" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#E53935] typing-dot-2" />
                          <span className="w-1.5 h-1.5 rounded-full bg-[#E53935] typing-dot-3" />
                        </div>
                      ) : (
                        <>
                          <MarkdownContent content={msg.content} />
                          {!streaming && (
                            <div className="flex items-center gap-1 mt-3">
                              <button
                                type="button"
                                onClick={() => handleCopy(msg)}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-[#737373] hover:text-[#F5F5F5] hover:bg-[#151515] cursor-pointer"
                              >
                                {copiedId === msg.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                                    <span>Copiado</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copiar</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRegenerate(idx)}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-[#737373] hover:text-[#F5F5F5] hover:bg-[#151515] cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Regenerar</span>
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Compositor */}
        <div className="px-4 sm:px-6 pb-4 pt-2 bg-[#090909] shrink-0">
          <div className="max-w-3xl mx-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend(input);
              }}
              onDragOver={(e) => {
                if (!supportsMultimodal) return;
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.length) {
                  handleAddFiles(e.dataTransfer.files);
                }
              }}
              className={`rounded-xl bg-[#151515] border transition-colors p-2.5 flex flex-col gap-2 ${
                isDragging ? 'border-[#E53935]' : 'border-[#242424] focus-within:border-[#3A3A3A]'
              }`}
            >
              {pendingAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2 px-1 pt-1">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 pr-1.5 pl-2 py-1.5 rounded-lg bg-[#0D0D0D] border border-[#242424] text-xs text-[#D4D4D4] max-w-[220px]"
                    >
                      {att.kind === 'image' && att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.name}
                          className="w-7 h-7 rounded object-cover shrink-0"
                        />
                      ) : att.kind === 'image' ? (
                        <ImageIcon className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#E53935] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[#F5F5F5]">{att.name}</p>
                        <p className="text-[10px] text-[#737373] font-mono tabular-nums">
                          {formatBytes(att.sizeBytes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        aria-label={`Quitar ${att.name}`}
                        className="p-0.5 rounded text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const files = Array.from(e.clipboardData.files ?? []);
                  if (files.length > 0 && supportsMultimodal) {
                    handleAddFiles(files);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend(input);
                  }
                }}
                rows={2}
                placeholder={`Escribe un mensaje para ${currentAgent?.name ?? 'Kimi IA'}...`}
                aria-label="Mensaje"
                className="w-full resize-none bg-transparent px-2 py-1 text-[14.5px] text-[#F5F5F5] placeholder-[#737373] focus:outline-none max-h-[180px]"
              />

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={[
                  supportsImages ? 'image/*' : '',
                  supportsFiles
                    ? '.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.sql,.html,.css,.xml,.yml,.yaml'
                    : '',
                ]
                  .filter(Boolean)
                  .join(',')}
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleAddFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />

              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  {supportsMultimodal ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={streaming || pendingAttachments.length >= MAX_ATTACHMENTS}
                      title="Adjuntar imágenes, PDF o archivos de texto (máx. 5 MB)"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1F1F1F] disabled:opacity-40 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Adjuntar</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#525252] whitespace-nowrap">
                      Solo texto
                    </span>
                  )}
                  <span className="text-[11px] text-[#737373] truncate">
                    {supportsMultimodal
                      ? 'Fotos, PDF o texto · máx. 5 MB'
                      : 'Enter para enviar · Shift + Enter para nueva línea'}
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={(!input.trim() && pendingAttachments.length === 0) || streaming}
                  aria-label="Enviar mensaje"
                  className="w-8 h-8 rounded-lg bg-[#E53935] hover:bg-[#C62828] disabled:bg-[#242424] disabled:text-[#737373] text-[#F5F5F5] flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) handleDeleteConversation(deleteTargetId);
        }}
        title="Eliminar conversación"
        description="Esta acción eliminará permanentemente la conversación de tu cuenta."
        confirmLabel="Eliminar"
        destructive
      />
    </div>
  );
}
