import {
  Boxes,
  Check,
  GitBranch,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import type { ToastVariant } from '../../types';

type CustomProviderProtocol = 'openai_compatible' | 'gemini_compatible';

interface ProviderRow {
  id: string;
  name: string;
  adapter_type: string;
  description: string;
  is_enabled: boolean;
  is_active_default: boolean;
  env_key_name: string;
  env_configured: boolean;
  last_error: string | null;
  last_checked_at?: string | null;
}

interface CustomProviderRow {
  id: string;
  name: string;
  slug: string;
  protocol: CustomProviderProtocol;
  baseUrl: string;
  description: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  isEnabled: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  detectedCount: number;
  enabledCount: number;
  publicCount: number;
  createdAt: string;
  updatedAt: string;
}

interface DiscoveredModelPreview {
  provider_model_name: string;
  name: string;
  category: string;
  task_type: string;
  context_window: string;
  supports_images: boolean;
  supports_files: boolean;
}

interface ModelRow {
  id: string;
  api_id: string;
  provider_id: string;
  provider_name?: string;
  provider_model_name: string;
  name: string;
  origin: 'kimitech' | 'external';
  is_custom?: boolean;
  supports_images?: boolean;
  supports_files?: boolean;
  task_type: string;
  capabilities?: string[];
  context_window?: string;
  is_enabled: boolean;
  is_public: boolean;
  is_default: boolean;
  status: string;
}

interface SystemSettingRow {
  key: string;
  value: unknown;
  description?: string;
  updated_at?: string;
}

interface InferenceSettingsValue {
  streamingEnabled: boolean;
  maxContextMessages: number;
  maxAttachmentMb: number;
  allowMultimodalUploads: boolean;
  timeoutSeconds: number;
}

const DEFAULT_INFERENCE: InferenceSettingsValue = {
  streamingEnabled: true,
  maxContextMessages: 24,
  maxAttachmentMb: 5,
  allowMultimodalUploads: true,
  timeoutSeconds: 60,
};

const ROUTING_TASKS: Array<{ id: string; label: string; description: string }> = [
  { id: 'general', label: 'Conversación general', description: 'Consultas cotidianas, redacción y análisis abierto.' },
  { id: 'fast', label: 'Respuestas rápidas', description: 'Tareas de baja latencia, bots y clasificación.' },
  { id: 'reasoning', label: 'Razonamiento', description: 'Problemas lógicos complejos y planificación.' },
  { id: 'code', label: 'Programación', description: 'Generación, depuración y revisión de código.' },
  { id: 'multimodal', label: 'Imágenes y archivos', description: 'Prompts con fotos, PDFs y adjuntos de texto.' },
];

interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  protocol: CustomProviderProtocol;
  baseUrl: string;
  description: string;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    description: 'Inferencia ultrarrápida compatible con OpenAI (Llama, Mixtral, Qwen).',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    protocol: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    description: 'Acceso unificado a cientos de modelos comerciales y abiertos.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    description: 'Modelos DeepSeek Chat y Reasoner.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    name: 'Mistral',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    description: 'Familia Mistral, Pixtral y Codestral.',
  },
  {
    id: 'together',
    label: 'Together AI',
    name: 'Together AI',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    description: 'Modelos abiertos optimizados con API OpenAI compatible.',
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    name: 'Fireworks AI',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    description: 'Inferencia rápida para modelos abiertos y multimodales.',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    name: 'xAI',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.x.ai/v1',
    description: 'Modelos Grok compatibles con el protocolo OpenAI.',
  },
  {
    id: 'gemini_compat',
    label: 'Gemini API',
    name: 'Google AI (Custom)',
    protocol: 'gemini_compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    description: 'Endpoint compatible con la API nativa de Gemini.',
  },
  {
    id: 'custom',
    label: 'Personalizado',
    name: '',
    protocol: 'openai_compatible',
    baseUrl: 'https://',
    description: '',
  },
];

function formatSyncDate(iso?: string | null): string {
  if (!iso) return 'Sin sincronizar';
  try {
    return new Date(iso).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function AdminInfrastructurePage({
  mode,
  onNotify,
}: {
  mode: 'models' | 'providers' | 'inference-settings' | 'model-routing';
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken } = useAuth();
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [customProviders, setCustomProviders] = useState<CustomProviderRow[]>([]);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingModelIds, setUpdatingModelIds] = useState<Set<string>>(() => new Set());

  // Filtros en Models
  const [originFilter, setOriginFilter] = useState<'all' | 'custom' | 'external' | 'kimitech'>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [modelSearch, setModelSearch] = useState('');

  // Configuración global
  const [inference, setInference] = useState<InferenceSettingsValue>(DEFAULT_INFERENCE);
  const [defaultModelId, setDefaultModelId] = useState<string>('kimi-core-general');
  const [routing, setRouting] = useState<Record<string, string>>({
    general: 'kimi-core-general',
    fast: 'kimi-core-fast',
    reasoning: 'kimi-core-general',
    code: 'kimi-core-general',
    multimodal: 'kimi-core-general',
  });

  // Modal de proveedor personalizado
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<CustomProviderRow | null>(null);
  const [formName, setFormName] = useState('');
  const [formProtocol, setFormProtocol] = useState<CustomProviderProtocol>('openai_compatible');
  const [formBaseUrl, setFormBaseUrl] = useState('https://api.groq.com/openai/v1');
  const [formApiKey, setFormApiKey] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formAutoSync, setFormAutoSync] = useState(true);
  const [formIsEnabled, setFormIsEnabled] = useState(true);
  const [submittingProvider, setSubmittingProvider] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoverPreview, setDiscoverPreview] = useState<{
    count: number;
    models: DiscoveredModelPreview[];
  } | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomProviderRow | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!accessToken) return;
    if (!silent) setLoading(true);
    try {
      const [pRes, cpRes, mRes, sRes] = await Promise.all([
        apiRequest<{ providers: ProviderRow[] }>('/api/admin/providers', { token: accessToken }),
        apiRequest<{ providers: CustomProviderRow[] }>('/api/admin/custom-providers', {
          token: accessToken,
        }),
        apiRequest<{ models: ModelRow[] }>('/api/admin/models', { token: accessToken }),
        apiRequest<{ settings: SystemSettingRow[] }>('/api/admin/settings', { token: accessToken }),
      ]);
      setProviders(pRes.providers);
      setCustomProviders(cpRes.providers);
      setModels(mRes.models);

      const settingsMap = new Map(sRes.settings.map((s) => [s.key, s.value]));
      const savedInf = settingsMap.get('inference_settings') as Partial<InferenceSettingsValue> | undefined;
      if (savedInf && typeof savedInf === 'object') {
        setInference({
          streamingEnabled: savedInf.streamingEnabled ?? true,
          maxContextMessages: Number(savedInf.maxContextMessages) || 24,
          maxAttachmentMb: Number(savedInf.maxAttachmentMb) || 5,
          allowMultimodalUploads: savedInf.allowMultimodalUploads ?? true,
          timeoutSeconds: Number(savedInf.timeoutSeconds) || 60,
        });
      }
      const savedDef = settingsMap.get('default_model_id');
      if (typeof savedDef === 'string' && savedDef) {
        setDefaultModelId(savedDef);
      }
      const savedRouting = settingsMap.get('task_routing') as Record<string, string> | undefined;
      if (savedRouting && typeof savedRouting === 'object') {
        setRouting((prev) => ({ ...prev, ...savedRouting }));
      }
    } catch (err) {
      onNotify(
        'Error al cargar infraestructura',
        err instanceof Error ? err.message : undefined,
        'error',
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreateProvider = () => {
    const groq = PROVIDER_PRESETS[0];
    setEditingProvider(null);
    setFormName(groq.name);
    setFormProtocol(groq.protocol);
    setFormBaseUrl(groq.baseUrl);
    setFormApiKey('');
    setFormDescription(groq.description);
    setFormAutoSync(true);
    setFormIsEnabled(true);
    setDiscoverPreview(null);
    setDiscoverError(null);
    setProviderModalOpen(true);
  };

  const openEditProvider = (cp: CustomProviderRow) => {
    setEditingProvider(cp);
    setFormName(cp.name);
    setFormProtocol(cp.protocol);
    setFormBaseUrl(cp.baseUrl);
    setFormApiKey('');
    setFormDescription(cp.description);
    setFormAutoSync(false);
    setFormIsEnabled(cp.isEnabled);
    setDiscoverPreview(null);
    setDiscoverError(null);
    setProviderModalOpen(true);
  };

  const applyPreset = (preset: ProviderPreset) => {
    if (preset.name) setFormName(preset.name);
    setFormProtocol(preset.protocol);
    setFormBaseUrl(preset.baseUrl);
    setFormDescription(preset.description);
    setDiscoverPreview(null);
    setDiscoverError(null);
  };

  const handleTestDiscover = async () => {
    if (!accessToken) return;
    setDiscovering(true);
    setDiscoverError(null);
    setDiscoverPreview(null);
    try {
      const res = await apiRequest<{
        baseUrl: string;
        count: number;
        models: DiscoveredModelPreview[];
      }>('/api/admin/custom-providers/discover', {
        method: 'POST',
        token: accessToken,
        body: {
          protocol: formProtocol,
          baseUrl: formBaseUrl.trim(),
          apiKey: formApiKey.trim() || undefined,
          providerId: editingProvider?.id,
        },
      });
      setDiscoverPreview({ count: res.count, models: res.models });
      onNotify(
        `${res.count} modelos detectados`,
        'Conexión verificada correctamente.',
        'success',
      );
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'No se pudo conectar al proveedor.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleSubmitProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    if (!formName.trim() || !formBaseUrl.trim()) {
      onNotify('Completa nombre y URL base', undefined, 'error');
      return;
    }
    if (!editingProvider && !formApiKey.trim()) {
      onNotify('Ingresa la API Key del proveedor', undefined, 'error');
      return;
    }

    setSubmittingProvider(true);
    try {
      if (editingProvider) {
        const res = await apiRequest<{ provider: CustomProviderRow; syncError?: string | null }>(
          `/api/admin/custom-providers/${editingProvider.id}`,
          {
            method: 'PATCH',
            token: accessToken,
            body: {
              name: formName.trim(),
              protocol: formProtocol,
              baseUrl: formBaseUrl.trim(),
              apiKey: formApiKey.trim() || undefined,
              description: formDescription.trim(),
              isEnabled: formIsEnabled,
              autoSync: formAutoSync,
            },
          },
        );
        onNotify(
          'Proveedor actualizado',
          res.syncError
            ? `Guardado, pero falló la sincronización: ${res.syncError}`
            : `${res.provider.detectedCount} modelos registrados.`,
          res.syncError ? 'info' : 'success',
        );
      } else {
        const res = await apiRequest<{
          provider: CustomProviderRow;
          detectedCount: number;
          syncError?: string | null;
        }>('/api/admin/custom-providers', {
          method: 'POST',
          token: accessToken,
          body: {
            name: formName.trim(),
            protocol: formProtocol,
            baseUrl: formBaseUrl.trim(),
            apiKey: formApiKey.trim(),
            description: formDescription.trim(),
            isEnabled: formIsEnabled,
            autoSync: formAutoSync,
          },
        });
        onNotify(
          'Proveedor guardado',
          res.syncError
            ? `Se guardó, pero la autodetección falló: ${res.syncError}`
            : `${res.detectedCount} modelos detectados y guardados. Ya puedes gestionarlos en Models.`,
          res.syncError ? 'info' : 'success',
        );
      }
      setProviderModalOpen(false);
      await load(true);
    } catch (err) {
      onNotify(
        'No se pudo guardar el proveedor',
        err instanceof Error ? err.message : undefined,
        'error',
      );
    } finally {
      setSubmittingProvider(false);
    }
  };

  const handleSyncCustomProvider = async (cp: CustomProviderRow) => {
    if (!accessToken) return;
    setSyncingId(cp.id);
    try {
      const res = await apiRequest<{ provider: CustomProviderRow; detectedCount: number }>(
        `/api/admin/custom-providers/${cp.id}/sync`,
        { method: 'POST', token: accessToken },
      );
      await load(true);
      onNotify(
        `Modelos sincronizados (${cp.name})`,
        `${res.detectedCount} modelos detectados. Se conservaron tus permisos previos.`,
        'success',
      );
    } catch (err) {
      await load(true);
      onNotify(
        `Error al sincronizar ${cp.name}`,
        err instanceof Error ? err.message : undefined,
        'error',
      );
    } finally {
      setSyncingId(null);
    }
  };

  const handleToggleCustomProvider = async (cp: CustomProviderRow) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/custom-providers/${cp.id}`, {
        method: 'PATCH',
        token: accessToken,
        body: { isEnabled: !cp.isEnabled },
      });
      await load(true);
      onNotify(
        cp.isEnabled ? 'Proveedor deshabilitado' : 'Proveedor habilitado',
        cp.name,
        'success',
      );
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleDeleteCustomProvider = async () => {
    if (!accessToken || !deleteTarget) return;
    try {
      await apiRequest(`/api/admin/custom-providers/${deleteTarget.id}`, {
        method: 'DELETE',
        token: accessToken,
      });
      const removedName = deleteTarget.name;
      setDeleteTarget(null);
      await load(true);
      onNotify('Proveedor eliminado', `${removedName} y sus modelos fueron retirados.`, 'success');
    } catch (err) {
      onNotify('Error al eliminar', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const setActiveProvider = async (id: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/providers/${id}`, {
        method: 'PATCH',
        body: { is_active_default: true, is_enabled: true },
        token: accessToken,
      });
      await load(true);
      onNotify('Proveedor predeterminado actualizado', id, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const toggleProviderEnabled = async (p: ProviderRow) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/providers/${p.id}`, {
        method: 'PATCH',
        body: { is_enabled: !p.is_enabled },
        token: accessToken,
      });
      await load(true);
      onNotify('Estado de proveedor actualizado', p.name, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const toggleModelFlag = async (model: ModelRow, field: 'is_enabled' | 'is_public' | 'is_default') => {
    if (!accessToken || updatingModelIds.has(model.id)) return;
    setUpdatingModelIds((prev) => {
      const next = new Set(prev);
      next.add(model.id);
      return next;
    });
    const nextValue = field === 'is_default' ? true : !model[field];
    try {
      const res = await apiRequest<{ model: ModelRow }>(
        `/api/admin/models/${encodeURIComponent(model.id)}`,
        {
          method: 'PATCH',
          body: { [field]: nextValue },
          token: accessToken,
        },
      );

      // Actualiza únicamente la fila editada en sitio sin recargar ni resetear scroll/filtros
      setModels((prev) =>
        prev.map((m) => {
          if (m.id === model.id) {
            return { ...m, ...res.model };
          }
          if (field === 'is_default') {
            return { ...m, is_default: false };
          }
          return m;
        }),
      );

      onNotify('Modelo actualizado', model.name, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setUpdatingModelIds((prev) => {
        const next = new Set(prev);
        next.delete(model.id);
        return next;
      });
    }
  };

  const saveInferenceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    try {
      await Promise.all([
        apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: { key: 'inference_settings', value: inference },
          token: accessToken,
        }),
        apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: { key: 'default_model_id', value: defaultModelId },
          token: accessToken,
        }),
      ]);
      onNotify('Parámetros de inferencia guardados', undefined, 'success');
    } catch (err) {
      onNotify('No se pudo guardar', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveRouting = async () => {
    if (!accessToken) return;
    setSaving(true);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: { key: 'task_routing', value: routing },
        token: accessToken,
      });
      onNotify('Reglas de enrutamiento guardadas', undefined, 'success');
    } catch (err) {
      onNotify('No se pudo guardar el enrutamiento', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSaving(false);
    }
  };

  const providerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of models) {
      if (!map.has(m.provider_id)) {
        map.set(m.provider_id, m.provider_name || m.provider_id);
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [models]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return models.filter((m) => {
      if (originFilter === 'custom' && !m.is_custom) return false;
      if (originFilter === 'external' && (m.origin !== 'external' || m.is_custom)) return false;
      if (originFilter === 'kimitech' && m.origin !== 'kimitech') return false;
      if (providerFilter !== 'all' && m.provider_id !== providerFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.api_id} ${m.provider_model_name} ${m.provider_id} ${m.provider_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [models, originFilter, providerFilter, modelSearch]);

  if (mode === 'providers') {
    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Providers
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Gestiona los adaptadores del servidor y conecta tus propios proveedores para detectar sus modelos automáticamente.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={() => void load(false)}
                disabled={loading}
              >
                Verificar
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={openCreateProvider}
              >
                Añadir proveedor
              </Button>
            </div>
          </div>

          {/* Proveedores personalizados */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#F5F5F5]">
                  Proveedores personalizados
                </h3>
                <p className="text-xs text-[#737373] mt-0.5">
                  Las claves se cifran en servidor y nunca vuelven a exponerse completas. Los modelos detectados se listan en Models.
                </p>
              </div>
              <span className="text-xs font-mono text-[#737373] tabular-nums">
                {customProviders.length} {customProviders.length === 1 ? 'conectado' : 'conectados'}
              </span>
            </div>

            {loading ? (
              <p className="text-sm text-[#737373]">Cargando proveedores personalizados...</p>
            ) : customProviders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2A2A2A] bg-[#121212] p-8 text-center">
                <div className="w-10 h-10 rounded-lg bg-[#1A1A1A] border border-[#242424] flex items-center justify-center mx-auto text-[#A3A3A3]">
                  <PlugZap className="w-5 h-5" />
                </div>
                <h4 className="mt-3 text-sm font-medium text-[#F5F5F5]">
                  Aún no has agregado proveedores propios
                </h4>
                <p className="mt-1 text-xs text-[#737373] max-w-md mx-auto">
                  Conecta Groq, OpenRouter, DeepSeek, Mistral, Together, Fireworks, xAI o cualquier API compatible con OpenAI o Gemini. El sistema detectará los modelos disponibles automáticamente.
                </p>
                <div className="mt-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    onClick={openCreateProvider}
                  >
                    Conectar mi primer proveedor
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {customProviders.map((cp) => (
                  <div
                    key={cp.id}
                    className="p-5 rounded-xl bg-[#151515] border border-[#242424] flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h4 className="font-display text-lg font-semibold text-[#F5F5F5] truncate">
                              {cp.name}
                            </h4>
                            <span
                              className={`text-[11px] font-mono ${
                                cp.isEnabled ? 'text-[#4ADE80]' : 'text-[#737373]'
                              }`}
                            >
                              {cp.isEnabled ? 'Activo' : 'Pausado'}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-[#737373] truncate mt-0.5">
                            {cp.baseUrl}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono text-[#A3A3A3] shrink-0">
                          {cp.protocol === 'gemini_compatible' ? 'Gemini API' : 'OpenAI compat.'}
                        </span>
                      </div>

                      {cp.description && (
                        <p className="text-xs text-[#A3A3A3] leading-relaxed">{cp.description}</p>
                      )}

                      <div className="pt-3 border-t border-[#242424] grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-[#737373]">Clave</span>
                          <p className="font-mono text-[#D4D4D4] mt-0.5 truncate flex items-center gap-1">
                            <KeyRound className="w-3 h-3 text-[#737373] shrink-0" />
                            {cp.apiKeyMasked}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#737373]">Modelos</span>
                          <p className="font-mono text-[#F5F5F5] mt-0.5 tabular-nums">
                            {cp.enabledCount}/{cp.detectedCount} activos
                          </p>
                        </div>
                        <div>
                          <span className="text-[#737373]">Públicos</span>
                          <p className="font-mono text-[#A3A3A3] mt-0.5 tabular-nums">
                            {cp.publicCount} en chat
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[#737373]">
                        <span>Última sincronización: {formatSyncDate(cp.lastSyncAt)}</span>
                      </div>

                      {cp.lastError && (
                        <div className="px-3 py-2 rounded-lg bg-[#2A1414] border border-[#5A2020] text-xs text-[#FCA5A5] leading-relaxed">
                          {cp.lastError}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={syncingId === cp.id}
                        icon={<RefreshCw className={`w-3.5 h-3.5 ${syncingId === cp.id ? 'animate-spin' : ''}`} />}
                        onClick={() => handleSyncCustomProvider(cp)}
                      >
                        {syncingId === cp.id ? 'Sincronizando...' : 'Sincronizar modelos'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Pencil className="w-3.5 h-3.5" />}
                        onClick={() => openEditProvider(cp)}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleToggleCustomProvider(cp)}
                      >
                        {cp.isEnabled ? 'Deshabilitar' : 'Habilitar'}
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cp)}
                        className="ml-auto p-2 rounded-lg text-[#737373] hover:text-[#FCA5A5] hover:bg-[#241616] transition-colors cursor-pointer"
                        title="Eliminar proveedor"
                        aria-label={`Eliminar ${cp.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Adaptadores integrados en servidor */}
          <section className="space-y-4 pt-2 border-t border-[#1F1F1F]">
            <div>
              <h3 className="font-display text-base font-semibold text-[#F5F5F5]">
                Adaptadores integrados del servidor
              </h3>
              <p className="text-xs text-[#737373] mt-0.5">
                Configurados mediante variables de entorno del servidor.
              </p>
            </div>

            {loading ? (
              <p className="text-sm text-[#737373]">Cargando adaptadores...</p>
            ) : providers.length === 0 ? (
              <EmptyState
                icon={<Server className="w-5 h-5" />}
                title="Sin adaptadores base registrados"
                description="Ejecuta supabase/seed.sql en el editor SQL de Supabase para cargar los adaptadores iniciales."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {providers.map((p) => (
                  <div
                    key={p.id}
                    className="p-6 rounded-xl bg-[#151515] border border-[#242424] flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-lg font-semibold text-[#F5F5F5]">
                            {p.name}
                          </h3>
                          <p className="text-xs font-mono text-[#737373] mt-0.5">
                            Adaptador: {p.adapter_type}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-mono ${p.env_configured ? 'text-[#4ADE80]' : 'text-[#737373]'}`}
                        >
                          {p.env_configured ? 'Clave presente' : 'Sin clave'}
                        </span>
                      </div>
                      <p className="text-sm text-[#A3A3A3] leading-relaxed">{p.description}</p>
                      <div className="pt-2 border-t border-[#242424] grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-[#737373]">Variable de entorno</span>
                          <p className="font-mono text-[#D4D4D4] mt-0.5">{p.env_key_name}</p>
                        </div>
                        <div>
                          <span className="text-[#737373]">Estado operativo</span>
                          <p className="text-[#D4D4D4] mt-0.5">
                            {p.is_enabled ? 'Habilitado' : 'Deshabilitado'}
                            {p.is_active_default ? ' · Por defecto' : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant={p.is_active_default ? 'secondary' : 'primary'}
                        size="sm"
                        disabled={p.is_active_default || !p.env_configured}
                        onClick={() => setActiveProvider(p.id)}
                      >
                        {p.is_active_default ? 'Activo por defecto' : 'Usar por defecto'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleProviderEnabled(p)}
                      >
                        {p.is_enabled ? 'Deshabilitar' : 'Habilitar'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Modal crear / editar proveedor personalizado */}
        <Modal
          open={providerModalOpen}
          onClose={() => setProviderModalOpen(false)}
          title={editingProvider ? `Editar ${editingProvider.name}` : 'Añadir proveedor personalizado'}
          description="Ingresa la URL base y tu API Key. El sistema consultará el endpoint /models para detectar automáticamente los modelos disponibles."
          size="lg"
          footer={
            <>
              <Button variant="secondary" onClick={() => setProviderModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                variant="primary"
                disabled={submittingProvider}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={handleSubmitProvider}
              >
                {submittingProvider
                  ? 'Guardando...'
                  : editingProvider
                    ? 'Guardar cambios'
                    : 'Guardar y detectar'}
              </Button>
            </>
          }
        >
          <form onSubmit={handleSubmitProvider} className="space-y-5">
            {!editingProvider && (
              <div className="space-y-2">
                <span className="text-xs text-[#A3A3A3]">Plantillas rápidas</span>
                <div className="flex flex-wrap gap-1.5">
                  {PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`px-2.5 py-1.5 rounded-md text-xs border transition-colors cursor-pointer ${
                        formBaseUrl === preset.baseUrl && preset.id !== 'custom'
                          ? 'bg-[#241616] border-[#E53935]/60 text-[#F5F5F5]'
                          : 'bg-[#0D0D0D] border-[#242424] text-[#A3A3A3] hover:text-[#F5F5F5] hover:border-[#3A3A3A]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs text-[#A3A3A3]">Nombre del proveedor</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ej. Groq, OpenRouter, DeepSeek"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-[#A3A3A3]">Protocolo API</span>
                <select
                  value={formProtocol}
                  onChange={(e) => {
                    setFormProtocol(e.target.value as CustomProviderProtocol);
                    setDiscoverPreview(null);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
                >
                  <option value="openai_compatible">OpenAI compatible (/models, /chat/completions)</option>
                  <option value="gemini_compatible">Gemini compatible (/models, :generateContent)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#A3A3A3]">URL Base (HTTPS)</span>
              <input
                type="url"
                required
                value={formBaseUrl}
                onChange={(e) => {
                  setFormBaseUrl(e.target.value);
                  setDiscoverPreview(null);
                }}
                placeholder="https://api.groq.com/openai/v1"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
              />
              <span className="block text-[11px] text-[#737373]">
                El servidor consultará <code className="font-mono text-[#A3A3A3]">{formBaseUrl.replace(/\/+$/, '') || '...'}/models</code> para detectar modelos.
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#A3A3A3]">
                API Key {editingProvider ? '(deja vacío para conservar la clave actual)' : ''}
              </span>
              <input
                type="password"
                required={!editingProvider}
                value={formApiKey}
                onChange={(e) => setFormApiKey(e.target.value)}
                autoComplete="new-password"
                placeholder={editingProvider ? editingProvider.apiKeyMasked : 'Pega aquí tu API Key'}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs text-[#A3A3A3]">Descripción interna (opcional)</span>
              <input
                type="text"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Notas sobre este proveedor o cuenta"
                className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
              />
            </label>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#242424]">
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-[#D4D4D4] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formAutoSync}
                    onChange={(e) => setFormAutoSync(e.target.checked)}
                    className="w-4 h-4 accent-[#E53935]"
                  />
                  Detectar y guardar modelos automáticamente al guardar
                </label>
                <label className="flex items-center gap-2 text-xs text-[#A3A3A3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsEnabled}
                    onChange={(e) => setFormIsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#E53935]"
                  />
                  Proveedor habilitado para inferencia
                </label>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={discovering || !formBaseUrl.trim() || (!formApiKey.trim() && !editingProvider)}
                icon={<RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} />}
                onClick={handleTestDiscover}
              >
                {discovering ? 'Detectando...' : 'Probar y detectar modelos'}
              </Button>
            </div>

            {discoverError && (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#2A1414] border border-[#5A2020] text-xs text-[#FCA5A5] leading-relaxed">
                {discoverError}
              </div>
            )}

            {discoverPreview && (
              <div className="rounded-lg border border-[#242424] bg-[#0D0D0D] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#242424] flex items-center justify-between text-xs">
                  <span className="text-[#4ADE80] font-medium">
                    {discoverPreview.count} modelos detectados
                  </span>
                  <span className="text-[#737373]">
                    {discoverPreview.count > discoverPreview.models.length
                      ? `Mostrando ${discoverPreview.models.length} de ${discoverPreview.count}`
                      : 'Vista previa'}
                  </span>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[#1C1C1C]">
                  {discoverPreview.models.map((dm) => (
                    <div
                      key={dm.provider_model_name}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="text-[#F5F5F5] truncate">{dm.name}</p>
                        <p className="font-mono text-[11px] text-[#737373] truncate">
                          {dm.provider_model_name}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#A3A3A3] shrink-0 tabular-nums">
                        {dm.context_window}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </Modal>

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleDeleteCustomProvider}
          title={`Eliminar ${deleteTarget?.name ?? 'proveedor'}`}
          description={`Se eliminará la clave cifrada y los ${deleteTarget?.detectedCount ?? 0} modelos detectados asociados a este proveedor.`}
          confirmLabel="Eliminar proveedor"
          destructive
        />
      </div>
    );
  }

  if (mode === 'inference-settings') {
    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-3xl mx-auto space-y-6">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Inference settings
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Parámetros globales de ejecución aplicados a las sesiones de chat y solicitudes multimodales.
            </p>
          </div>

          <form
            onSubmit={saveInferenceSettings}
            className="rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]"
          >
            <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[#F5F5F5]">Modelo predeterminado</p>
                <p className="text-xs text-[#737373] mt-0.5">
                  Usado cuando el cliente o agente no especifica un modelo explícito.
                </p>
              </div>
              <select
                value={defaultModelId}
                onChange={(e) => setDefaultModelId(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-64"
              >
                {models.length === 0 ? (
                  <option value="kimi-core-general">kimi-core-general</option>
                ) : (
                  models
                    .filter((m) => m.is_enabled)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.api_id})
                      </option>
                    ))
                )}
              </select>
            </div>

            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#F5F5F5]">Respuestas en streaming (SSE)</p>
                <p className="text-xs text-[#737373] mt-0.5">
                  Envía tokens progresivamente conforme se generan en el servidor.
                </p>
              </div>
              <input
                type="checkbox"
                checked={inference.streamingEnabled}
                onChange={(e) =>
                  setInference((prev) => ({ ...prev, streamingEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-[#E53935] cursor-pointer"
              />
            </div>

            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#F5F5F5]">Adjuntos multimodales</p>
                <p className="text-xs text-[#737373] mt-0.5">
                  Permite enviar imágenes, PDFs y archivos de texto en modelos compatibles.
                </p>
              </div>
              <input
                type="checkbox"
                checked={inference.allowMultimodalUploads}
                onChange={(e) =>
                  setInference((prev) => ({ ...prev, allowMultimodalUploads: e.target.checked }))
                }
                className="w-4 h-4 accent-[#E53935] cursor-pointer"
              />
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs text-[#A3A3A3]">Mensajes de contexto</span>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={inference.maxContextMessages}
                  onChange={(e) =>
                    setInference((prev) => ({
                      ...prev,
                      maxContextMessages: Math.max(2, Math.min(60, Number(e.target.value) || 24)),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] tabular-nums"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-[#A3A3A3]">Tamaño máx. archivo (MB)</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={inference.maxAttachmentMb}
                  onChange={(e) =>
                    setInference((prev) => ({
                      ...prev,
                      maxAttachmentMb: Math.max(1, Math.min(10, Number(e.target.value) || 5)),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] tabular-nums"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs text-[#A3A3A3]">Timeout proveedor (seg)</span>
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={inference.timeoutSeconds}
                  onChange={(e) =>
                    setInference((prev) => ({
                      ...prev,
                      timeoutSeconds: Math.max(10, Math.min(180, Number(e.target.value) || 60)),
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] tabular-nums"
                />
              </label>
            </div>

            <div className="p-4 flex items-center justify-end gap-3 bg-[#111111] rounded-b-xl">
              <span className="text-xs text-[#737373] mr-auto flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Persistido en system_settings
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={saving}
                icon={<Save className="w-3.5 h-3.5" />}
              >
                {saving ? 'Guardando...' : 'Guardar ajustes'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (mode === 'model-routing') {
    const enabledModels = models.filter((m) => m.is_enabled);
    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Model routing
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Asigna cada tipo de tarea a un alias lógico (incluidos los modelos de tus proveedores personalizados).
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={saving}
              icon={<Check className="w-3.5 h-3.5" />}
              onClick={saveRouting}
            >
              {saving ? 'Guardando...' : 'Guardar rutas'}
            </Button>
          </div>

          <div className="rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]">
            {ROUTING_TASKS.map((task) => {
              const selectedModel = models.find((m) => m.id === routing[task.id]);
              return (
                <div
                  key={task.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-3.5 h-3.5 text-[#E53935] shrink-0" />
                      <p className="text-sm font-medium text-[#F5F5F5]">{task.label}</p>
                    </div>
                    <p className="text-xs text-[#737373]">{task.description}</p>
                    {selectedModel && (
                      <p className="text-[11px] font-mono text-[#A3A3A3]">
                        Destino actual: {selectedModel.provider_name || selectedModel.provider_id} / {selectedModel.provider_model_name}
                      </p>
                    )}
                  </div>

                  <select
                    value={routing[task.id] ?? 'kimi-core-general'}
                    onChange={(e) =>
                      setRouting((prev) => ({ ...prev, [task.id]: e.target.value }))
                    }
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-72 shrink-0"
                  >
                    {enabledModels.length === 0 ? (
                      <>
                        <option value="kimi-core-general">kimi-core-general</option>
                        <option value="kimi-core-fast">kimi-core-fast</option>
                      </>
                    ) : (
                      enabledModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.api_id} — {m.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // mode === 'models'
  const customModelsCount = models.filter((m) => m.is_custom).length;
  const publicModelsCount = models.filter((m) => m.is_public).length;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Models
              </h2>
              <span className="text-xs font-mono text-[#A3A3A3] tabular-nums">
                {publicModelsCount} públicos
              </span>
            </div>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Catálogo unificado sin límite de modelos públicos. Habilita, publica o elige tu modelo predeterminado.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#151515] border border-[#242424] w-fit overflow-x-auto max-w-full">
            {([
              ['all', 'Todos'],
              ['custom', `Personalizados (${customModelsCount})`],
              ['external', 'Base'],
              ['kimitech', 'KimiTech'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setOriginFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  originFilter === val
                    ? 'bg-[#242424] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Barra de búsqueda y filtro por proveedor */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              placeholder="Buscar por nombre, alias API o ID del proveedor..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] focus:outline-none focus:border-[#E53935]/70"
            />
          </div>
          {providerOptions.length > 1 && (
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] sm:w-56"
            >
              <option value="all">Todos los proveedores</option>
              {providerOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
          <span className="text-xs font-mono text-[#737373] whitespace-nowrap tabular-nums">
            {filteredModels.length} mostrados
          </span>
        </div>

        {loading ? (
          <p className="text-sm text-[#737373]">Cargando modelos...</p>
        ) : filteredModels.length === 0 ? (
          <EmptyState
            icon={<Boxes className="w-5 h-5" />}
            title="Sin modelos para este filtro"
            description="Prueba ajustando la búsqueda o agrega un proveedor personalizado en Providers para detectar nuevos modelos."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#242424] text-[#737373]">
                  <th className="px-4 py-3 font-medium">Modelo</th>
                  <th className="px-4 py-3 font-medium">Alias API</th>
                  <th className="px-4 py-3 font-medium">Proveedor / Real</th>
                  <th className="px-4 py-3 font-medium">Contexto</th>
                  <th className="px-4 py-3 font-medium">Adjuntos</th>
                  <th className="px-4 py-3 font-medium">Habilitado</th>
                  <th className="px-4 py-3 font-medium">Público</th>
                  <th className="px-4 py-3 font-medium text-right">Predeterminado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]">
                {filteredModels.map((m) => {
                  const multimodal =
                    typeof m.supports_images === 'boolean'
                      ? m.supports_images
                      : m.provider_id === 'gemini' && m.status !== 'roadmap';
                  const isBusy = updatingModelIds.has(m.id);
                  return (
                    <tr
                      key={m.id}
                      className={`hover:bg-[#191919] transition-opacity ${isBusy ? 'opacity-60' : ''}`}
                    >
                      <td className="px-4 py-3 font-medium text-[#F5F5F5] whitespace-nowrap">
                        <span>{m.name}</span>
                        {m.is_custom && (
                          <span className="ml-2 text-[10px] font-mono text-[#E53935]">
                            custom
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#D4D4D4] whitespace-nowrap">
                        {m.api_id}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap">
                        {m.provider_name || m.provider_id} / {m.provider_model_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap tabular-nums">
                        {m.context_window || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#A3A3A3] whitespace-nowrap">
                        {m.supports_files
                          ? 'Fotos y archivos'
                          : multimodal
                            ? 'Imágenes'
                            : 'Solo texto'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => toggleModelFlag(m, 'is_enabled')}
                          className={`cursor-pointer disabled:cursor-wait ${m.is_enabled ? 'text-[#4ADE80]' : 'text-[#737373]'}`}
                        >
                          {m.is_enabled ? 'Sí' : 'No'}
                        </button>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => toggleModelFlag(m, 'is_public')}
                          className={`cursor-pointer disabled:cursor-wait ${m.is_public ? 'text-[#F5F5F5]' : 'text-[#737373]'}`}
                        >
                          {m.is_public ? 'Sí' : 'No'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleModelFlag(m, 'is_default')}
                          disabled={m.is_default || isBusy}
                          className={`cursor-pointer disabled:cursor-default ${
                            m.is_default
                              ? 'text-[#E53935] font-medium'
                              : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                          }`}
                        >
                          {m.is_default ? 'Por defecto' : 'Establecer'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
