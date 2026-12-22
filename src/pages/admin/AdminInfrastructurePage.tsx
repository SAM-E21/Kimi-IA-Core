import { Boxes, Check, GitBranch, RefreshCw, Save, Server, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import type { ToastVariant } from '../../types';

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

interface ModelRow {
  id: string;
  api_id: string;
  provider_id: string;
  provider_model_name: string;
  name: string;
  origin: 'kimitech' | 'external';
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

export function AdminInfrastructurePage({
  mode,
  onNotify,
}: {
  mode: 'models' | 'providers' | 'inference-settings' | 'model-routing';
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken } = useAuth();
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [originFilter, setOriginFilter] = useState<'all' | 'external' | 'kimitech'>('all');
  const [inference, setInference] = useState<InferenceSettingsValue>(DEFAULT_INFERENCE);
  const [defaultModelId, setDefaultModelId] = useState<string>('kimi-core-general');
  const [routing, setRouting] = useState<Record<string, string>>({
    general: 'kimi-core-general',
    fast: 'kimi-core-fast',
    reasoning: 'kimi-core-general',
    code: 'kimi-core-general',
    multimodal: 'kimi-core-general',
  });

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const [pRes, mRes, sRes] = await Promise.all([
        apiRequest<{ providers: ProviderRow[] }>('/api/admin/providers', { token: accessToken }),
        apiRequest<{ models: ModelRow[] }>('/api/admin/models', { token: accessToken }),
        apiRequest<{ settings: SystemSettingRow[] }>('/api/admin/settings', { token: accessToken }),
      ]);
      setProviders(pRes.providers);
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
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const setActiveProvider = async (id: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/providers/${id}`, {
        method: 'PATCH',
        body: { is_active_default: true, is_enabled: true },
        token: accessToken,
      });
      await load();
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
      await load();
      onNotify('Estado de proveedor actualizado', p.name, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const toggleModelFlag = async (model: ModelRow, field: 'is_enabled' | 'is_public' | 'is_default') => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/models/${model.id}`, {
        method: 'PATCH',
        body: { [field]: field === 'is_default' ? true : !model[field] },
        token: accessToken,
      });
      await load();
      onNotify('Modelo actualizado', model.name, 'success');
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : undefined, 'error');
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

  const filteredModels = useMemo(() => {
    if (originFilter === 'all') return models;
    return models.filter((m) => m.origin === originFilter);
  }, [models, originFilter]);

  if (mode === 'providers') {
    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Providers
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Adaptadores de inferencia conectados en el servidor. Las claves API se gestionan solo en variables de entorno.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={load}
              disabled={loading}
            >
              Verificar
            </Button>
          </div>

          {loading ? (
            <p className="text-sm text-[#737373]">Cargando adaptadores...</p>
          ) : providers.length === 0 ? (
            <EmptyState
              icon={<Server className="w-5 h-5" />}
              title="Sin proveedores registrados"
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
        </div>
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
                className="px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-56"
              >
                {models.length === 0 ? (
                  <option value="kimi-core-general">kimi-core-general</option>
                ) : (
                  models.map((m) => (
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
                Asigna cada tipo de tarea a un alias lógico para poder cambiar de proveedor sin tocar los clientes.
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
                        Destino actual: {selectedModel.provider_id} / {selectedModel.provider_model_name}
                      </p>
                    )}
                  </div>

                  <select
                    value={routing[task.id] ?? 'kimi-core-general'}
                    onChange={(e) =>
                      setRouting((prev) => ({ ...prev, [task.id]: e.target.value }))
                    }
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-64 shrink-0"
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
  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Models
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Catálogo lógico expuesto al chat y a la API. Activa o publica modelos sin cambiar código cliente.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#151515] border border-[#242424] w-fit">
            {([
              ['all', 'Todos'],
              ['external', 'Proveedores'],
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

        {loading ? (
          <p className="text-sm text-[#737373]">Cargando modelos...</p>
        ) : filteredModels.length === 0 ? (
          <EmptyState
            icon={<Boxes className="w-5 h-5" />}
            title="No hay modelos cargados en Supabase"
            description="Ejecuta el contenido de supabase/seed.sql en el editor SQL de Supabase para registrar los modelos base (kimi-core-general, kimi-core-fast y kimi-core-1)."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#242424] text-[#737373]">
                  <th className="px-4 py-3 font-medium">Modelo</th>
                  <th className="px-4 py-3 font-medium">Alias API</th>
                  <th className="px-4 py-3 font-medium">Adaptador / Real</th>
                  <th className="px-4 py-3 font-medium">Contexto</th>
                  <th className="px-4 py-3 font-medium">Adjuntos</th>
                  <th className="px-4 py-3 font-medium">Habilitado</th>
                  <th className="px-4 py-3 font-medium">Público</th>
                  <th className="px-4 py-3 font-medium text-right">Predeterminado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]">
                {filteredModels.map((m) => {
                  const multimodal = m.provider_id === 'gemini' && m.status !== 'roadmap';
                  return (
                    <tr key={m.id} className="hover:bg-[#191919]">
                      <td className="px-4 py-3 font-medium text-[#F5F5F5] whitespace-nowrap">
                        {m.name}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#D4D4D4] whitespace-nowrap">
                        {m.api_id}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap">
                        {m.provider_id} / {m.provider_model_name}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap tabular-nums">
                        {m.context_window || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#A3A3A3] whitespace-nowrap">
                        {multimodal ? 'Fotos y archivos' : 'Solo texto'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleModelFlag(m, 'is_enabled')}
                          className={`cursor-pointer ${m.is_enabled ? 'text-[#4ADE80]' : 'text-[#737373]'}`}
                        >
                          {m.is_enabled ? 'Sí' : 'No'}
                        </button>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleModelFlag(m, 'is_public')}
                          className={`cursor-pointer ${m.is_public ? 'text-[#F5F5F5]' : 'text-[#737373]'}`}
                        >
                          {m.is_public ? 'Sí' : 'No'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleModelFlag(m, 'is_default')}
                          disabled={m.is_default}
                          className={`cursor-pointer ${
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
