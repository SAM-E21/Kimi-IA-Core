import {
  AlertTriangle,
  BarChart3,
  Check,
  Code2,
  Copy,
  FolderKanban,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { CodeBlock } from '../../components/ui/CodeBlock';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import type { ToastVariant } from '../../types';

type PortalTab = 'overview' | 'keys' | 'projects' | 'usage' | 'docs';

interface DeveloperLimits {
  enabled: boolean;
  isSuspended: boolean;
  maxKeys: number;
  maxProjects: number;
  maxRateLimitPerMin: number;
  dailyRequestLimit: number;
  monthlyTokenLimit: number;
  monthlyBudgetUsd: number;
  allowedScopes: string[];
  allowedModels: string[];
  notes: string;
}

interface DeveloperUsageWindow {
  todayRequests: number;
  monthRequests: number;
  monthTokens: number;
  monthPromptTokens: number;
  monthCompletionTokens: number;
  monthCostUsd: number;
  activeKeysCount: number;
  projectsCount: number;
}

interface DeveloperModel {
  id: string;
  api_id: string;
  name: string;
  category: string;
  context_window: string;
}

interface PricingItem {
  modelId: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  label: string;
}

interface DeveloperProject {
  id: string;
  name: string;
  slug: string;
  description: string;
  environment: string;
  status: string;
  created_at: string;
}

interface DeveloperApiKey {
  id: string;
  name: string;
  key_prefix: string;
  project_id: string;
  permissions: string[];
  rate_limit_per_min: number;
  status: 'active' | 'revoked';
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  projects?: { name?: string } | null;
}

interface DeveloperUsageReport {
  periodDays: number;
  metrics: {
    requests: number;
    successRate: number;
    errors: number;
    avgLatencyMs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  timeline: Array<{ date: string; requests: number; tokens: number; costUsd: number }>;
  byModel: Array<{ modelId: string; requests: number; tokens: number; costUsd: number }>;
  byKey: Array<{ keyId: string; label: string; requests: number; tokens: number; costUsd: number }>;
  recentLogs: Array<{
    id: string;
    key_label: string;
    project_name: string;
    model_id: string;
    endpoint: string;
    status_code: number;
    latency_ms: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    estimated_cost_usd: number;
    error_message?: string | null;
    created_at: string;
  }>;
}

const CHART_TOOLTIP = {
  backgroundColor: '#151515',
  border: '1px solid #242424',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F5F5F5',
};

const SCOPE_LABELS: Record<string, string> = {
  'chat:write': 'Inferencia (/v1/chat/completions)',
  'models:read': 'Leer modelos (/v1/models)',
  'usage:read': 'Consultar uso (/v1/usage)',
};

function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return `$${amount.toFixed(5)}`;
  return `$${amount.toFixed(2)}`;
}

function ProgressMeter({
  label,
  current,
  limit,
  format = (v: number) => v.toLocaleString('es-ES'),
}: {
  label: string;
  current: number;
  limit: number;
  format?: (v: number) => string;
}) {
  const unlimited = limit <= 0;
  const pct = unlimited ? 0 : Math.min(100, Math.round((current / limit) * 100));
  const warn = !unlimited && pct >= 85;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#A3A3A3]">{label}</span>
        <span className="font-mono tabular-nums text-[#F5F5F5]">
          {format(current)}{' '}
          <span className="text-[#737373]">/ {unlimited ? 'Sin tope' : format(limit)}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[#242424] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            unlimited ? 'bg-[#333333] w-0' : warn ? 'bg-[#E53935]' : 'bg-[#F5F5F5]'
          }`}
          style={{ width: `${unlimited ? 0 : pct}%` }}
        />
      </div>
    </div>
  );
}

export function DeveloperApiPage({
  onNotify,
}: {
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken, role } = useAuth();
  const [tab, setTab] = useState<PortalTab>('overview');
  const [loading, setLoading] = useState(true);
  const [limits, setLimits] = useState<DeveloperLimits | null>(null);
  const [usageWindow, setUsageWindow] = useState<DeveloperUsageWindow | null>(null);
  const [models, setModels] = useState<DeveloperModel[]>([]);
  const [pricing, setPricing] = useState<PricingItem[]>([]);
  const [projects, setProjects] = useState<DeveloperProject[]>([]);
  const [apiKeys, setApiKeys] = useState<DeveloperApiKey[]>([]);
  const [usageReport, setUsageReport] = useState<DeveloperUsageReport | null>(null);
  const [usageDays, setUsageDays] = useState<number>(30);

  // Modal crear proyecto
  const [projModalOpen, setProjModalOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projEnv, setProjEnv] = useState<'Producción' | 'Desarrollo' | 'Pruebas'>('Desarrollo');
  const [savingProj, setSavingProj] = useState(false);

  // Modal crear API key
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyProjectId, setKeyProjectId] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>(['chat:write', 'models:read']);
  const [keyRate, setKeyRate] = useState(20);
  const [savingKey, setSavingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const [ov, projRes, keysRes, usageRes] = await Promise.all([
        apiRequest<{
          limits: DeveloperLimits;
          usage: DeveloperUsageWindow;
          availableModels: DeveloperModel[];
          pricing: PricingItem[];
        }>('/api/developer/overview', { token: accessToken }),
        apiRequest<{ projects: DeveloperProject[] }>('/api/developer/projects', {
          token: accessToken,
        }),
        apiRequest<{ apiKeys: DeveloperApiKey[] }>('/api/developer/api-keys', {
          token: accessToken,
        }),
        apiRequest<DeveloperUsageReport>(`/api/developer/usage?days=${usageDays}`, {
          token: accessToken,
        }),
      ]);
      setLimits(ov.limits);
      setUsageWindow(ov.usage);
      setModels(ov.availableModels ?? []);
      setPricing(ov.pricing ?? []);
      setProjects(projRes.projects ?? []);
      setApiKeys(keysRes.apiKeys ?? []);
      setUsageReport(usageRes);
      if (projRes.projects?.length > 0) {
        setKeyProjectId((prev) =>
          prev && projRes.projects.some((p) => p.id === prev) ? prev : projRes.projects[0].id,
        );
      } else {
        setKeyProjectId('');
      }
      setKeyRate((prev) => Math.min(Math.max(1, prev || 20), ov.limits.maxRateLimitPerMin || 20));
      setKeyScopes((prev) => {
        const valid = prev.filter((s) => ov.limits.allowedScopes.includes(s));
        return valid.length > 0 ? valid : ov.limits.allowedScopes.slice(0, 2);
      });
    } catch (err) {
      onNotify('Error al cargar Portal API', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setLoading(false);
    }
  }, [accessToken, usageDays, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !projName.trim()) return;
    setSavingProj(true);
    try {
      const res = await apiRequest<{ project: DeveloperProject }>('/api/developer/projects', {
        method: 'POST',
        token: accessToken,
        body: { name: projName.trim(), description: projDesc.trim(), environment: projEnv },
      });
      setProjModalOpen(false);
      setProjName('');
      setProjDesc('');
      setKeyProjectId(res.project.id);
      await loadAll();
      onNotify('Proyecto creado', res.project.name, 'success');
    } catch (err) {
      onNotify('No se pudo crear el proyecto', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSavingProj(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/developer/projects/${id}`, { method: 'DELETE', token: accessToken });
      await loadAll();
      onNotify('Proyecto eliminado', undefined, 'success');
    } catch (err) {
      onNotify('Error al eliminar', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !keyName.trim() || !keyProjectId) return;
    setSavingKey(true);
    try {
      const res = await apiRequest<{ apiKey: DeveloperApiKey; secretKeyOnce: string }>(
        '/api/developer/api-keys',
        {
          method: 'POST',
          token: accessToken,
          body: {
            name: keyName.trim(),
            project_id: keyProjectId,
            permissions: keyScopes,
            rate_limit_per_min: Number(keyRate) || 10,
          },
        },
      );
      setKeyModalOpen(false);
      setKeyName('');
      setRevealedKey(res.secretKeyOnce);
      setCopiedSecret(false);
      await loadAll();
      onNotify('API Key creada', 'Cópiala ahora: no volverá a mostrarse.', 'success');
    } catch (err) {
      onNotify('No se pudo crear la API Key', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSavingKey(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/developer/api-keys/${id}/revoke`, {
        method: 'POST',
        token: accessToken,
      });
      await loadAll();
      onNotify('API Key revocada', undefined, 'success');
    } catch (err) {
      onNotify('No se pudo revocar', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://kimi-ia-core.ai.studio';
  const defaultApiModel = models[0]?.api_id || 'core/general';

  const pythonSnippet = `import requests

res = requests.post(
    "${baseUrl}/v1/chat/completions",
    headers={
        "Authorization": "Bearer km_live_TU_CLAVE",
        "Content-Type": "application/json",
    },
    json={
        "model": "${defaultApiModel}",
        "messages": [{"role": "user", "content": "Hola Kimi IA Core"}],
    },
    timeout=30,
)
print(res.json()["choices"][0]["message"]["content"])`;

  const curlSnippet = `curl -X POST "${baseUrl}/v1/chat/completions" \\
  -H "Authorization: Bearer km_live_TU_CLAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${defaultApiModel}",
    "messages": [{"role": "user", "content": "Hola Kimi IA Core"}]
  }'`;

  const tabs: Array<{ id: PortalTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Resumen y límites', icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'keys', label: 'Mis API Keys', icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'projects', label: 'Proyectos', icon: <FolderKanban className="w-3.5 h-3.5" /> },
    { id: 'usage', label: 'Gastos y consumo', icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'docs', label: 'Documentación', icon: <Code2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#090909]">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Encabezado */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono tracking-wider uppercase text-[#E53935]">
              Portal de APIs · {role === 'ADMIN' ? 'ADMIN' : 'API_USER'}
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Tus APIs, límites y gastos
            </h1>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Crea tus proyectos y API Keys y consulta el gasto estimado de tu consumo en tiempo real.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadAll()}
              disabled={loading}
            >
              Actualizar
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-3.5 h-3.5" />}
              disabled={loading || Boolean(limits?.isSuspended) || projects.length === 0}
              onClick={() => setKeyModalOpen(true)}
            >
              Nueva API Key
            </Button>
          </div>
        </div>

        {/* Banner si está pausado por admin */}
        {limits?.isSuspended && (
          <div className="rounded-xl border border-[#4B2121] bg-[#1F1212] p-4 flex items-start gap-3 text-sm text-[#FCA5A5]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#E53935]" />
            <div>
              <p className="font-medium text-[#F5F5F5]">Acceso API pausado por un administrador</p>
              <p className="text-xs text-[#FCA5A5]/90 mt-0.5">
                Tus API Keys están temporalmente bloqueadas y no puedes generar nuevas hasta que un administrador reactive el acceso.
              </p>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#242424] pb-px">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-[#E53935] text-[#F5F5F5]'
                  : 'border-transparent text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {loading || !limits || !usageWindow ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-[#121212] border border-[#242424] animate-pulse" />
            ))}
          </div>
        ) : tab === 'overview' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Gasto estimado (mes)', value: formatUsd(usageWindow.monthCostUsd) },
                { label: 'Tokens del mes', value: usageWindow.monthTokens.toLocaleString('es-ES') },
                { label: 'Peticiones hoy', value: usageWindow.todayRequests.toLocaleString('es-ES') },
                {
                  label: 'API Keys activas',
                  value: `${usageWindow.activeKeysCount} / ${limits.maxKeys}`,
                },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-[#242424] bg-[#121212] p-4">
                  <p className="text-xs text-[#A3A3A3]">{kpi.label}</p>
                  <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#242424] bg-[#121212] p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Cuotas asignadas por Admin</h2>
                <ProgressMeter
                  label="Peticiones hoy"
                  current={usageWindow.todayRequests}
                  limit={limits.dailyRequestLimit}
                />
                <ProgressMeter
                  label="Tokens este mes"
                  current={usageWindow.monthTokens}
                  limit={limits.monthlyTokenLimit}
                />
                <ProgressMeter
                  label="Presupuesto mensual estimado"
                  current={usageWindow.monthCostUsd}
                  limit={limits.monthlyBudgetUsd}
                  format={formatUsd}
                />
                <ProgressMeter
                  label="API Keys activas"
                  current={usageWindow.activeKeysCount}
                  limit={limits.maxKeys}
                />
                <ProgressMeter
                  label="Proyectos propios"
                  current={usageWindow.projectsCount}
                  limit={limits.maxProjects}
                />
              </div>

              <div className="rounded-xl border border-[#242424] bg-[#121212] p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Permisos y modelos habilitados</h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-[#1E1E1E]">
                    <span className="text-[#A3A3A3]">Rate limit máximo por key</span>
                    <span className="font-mono text-[#F5F5F5] tabular-nums">
                      {limits.maxRateLimitPerMin} req/min
                    </span>
                  </div>
                  <div className="py-1.5 border-b border-[#1E1E1E]">
                    <p className="text-[#A3A3A3] mb-1.5">Scopes autorizados</p>
                    <div className="flex flex-wrap gap-1.5">
                      {limits.allowedScopes.map((s) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded bg-[#1C1C1C] border border-[#2A2A2A] font-mono text-[11px] text-[#F5F5F5]"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="py-1.5">
                    <p className="text-[#A3A3A3] mb-1.5">Modelos permitidos</p>
                    <div className="flex flex-wrap gap-1.5">
                      {models.map((m) => (
                        <span
                          key={m.id}
                          className="px-2 py-0.5 rounded bg-[#1C1C1C] border border-[#2A2A2A] font-mono text-[11px] text-[#D4D4D4]"
                        >
                          {m.api_id}
                        </span>
                      ))}
                    </div>
                  </div>
                  {limits.notes && (
                    <div className="rounded-lg bg-[#0D0D0D] border border-[#242424] p-3 text-xs text-[#A3A3A3]">
                      Nota del administrador: <span className="text-[#F5F5F5]">{limits.notes}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {projects.length === 0 && (
              <EmptyState
                icon={<FolderKanban className="w-5 h-5" />}
                title="Crea tu primer proyecto"
                description="Antes de generar una API Key, crea un proyecto propio para organizar tus claves y gastos."
                actionLabel="Crear proyecto"
                onAction={() => setProjModalOpen(true)}
              />
            )}
          </div>
        ) : tab === 'keys' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#A3A3A3] tabular-nums">
                {usageWindow.activeKeysCount} de {limits.maxKeys} API Keys activas · tope{' '}
                {limits.maxRateLimitPerMin} req/min
              </p>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                disabled={Boolean(limits.isSuspended) || projects.length === 0}
                onClick={() => setKeyModalOpen(true)}
              >
                Crear API Key
              </Button>
            </div>

            {projects.length === 0 ? (
              <EmptyState
                icon={<FolderKanban className="w-5 h-5" />}
                title="Sin proyectos todavía"
                description="Necesitas crear un proyecto antes de emitir tu primera API Key."
                actionLabel="Crear proyecto"
                onAction={() => setProjModalOpen(true)}
              />
            ) : apiKeys.length === 0 ? (
              <EmptyState
                icon={<KeyRound className="w-5 h-5" />}
                title="Aún no tienes API Keys"
                description="Genera una clave privada para consumir los endpoints /v1 desde tus aplicaciones."
                actionLabel="Crear API Key"
                onAction={() => setKeyModalOpen(true)}
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#121212]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#242424] text-[#737373]">
                      <th className="px-4 py-3 font-medium">Nombre</th>
                      <th className="px-4 py-3 font-medium">Prefijo</th>
                      <th className="px-4 py-3 font-medium">Proyecto</th>
                      <th className="px-4 py-3 font-medium">Límite</th>
                      <th className="px-4 py-3 font-medium">Estado</th>
                      <th className="px-4 py-3 font-medium text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242424]">
                    {apiKeys.map((k) => (
                      <tr key={k.id} className="hover:bg-[#171717]">
                        <td className="px-4 py-3 font-medium text-[#F5F5F5]">{k.name}</td>
                        <td className="px-4 py-3 font-mono text-[#A3A3A3]">{k.key_prefix}…</td>
                        <td className="px-4 py-3 text-[#A3A3A3]">{k.projects?.name ?? 'Proyecto'}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#A3A3A3]">
                          {k.rate_limit_per_min}/min
                        </td>
                        <td className="px-4 py-3">
                          <span className={k.status === 'active' ? 'text-[#4ADE80]' : 'text-[#737373]'}>
                            {k.status === 'active' ? 'Activa' : 'Revocada'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {k.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeKey(k.id)}
                              className="text-[#F87171] hover:underline cursor-pointer"
                            >
                              Revocar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === 'projects' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#A3A3A3] tabular-nums">
                {projects.length} de {limits.maxProjects} proyectos permitidos
              </p>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                disabled={Boolean(limits.isSuspended) || projects.length >= limits.maxProjects}
                onClick={() => setProjModalOpen(true)}
              >
                Nuevo proyecto
              </Button>
            </div>

            {projects.length === 0 ? (
              <EmptyState
                icon={<FolderKanban className="w-5 h-5" />}
                title="Sin proyectos"
                description="Crea tu primer proyecto para agrupar API Keys y medir gastos."
                actionLabel="Nuevo proyecto"
                onAction={() => setProjModalOpen(true)}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-[#242424] bg-[#121212] p-5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-[#F5F5F5] truncate">{p.name}</p>
                      <p className="text-xs font-mono text-[#737373]">
                        {p.slug} · {p.environment}
                      </p>
                      {p.description && <p className="text-xs text-[#A3A3A3]">{p.description}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject(p.id)}
                      title="Eliminar proyecto"
                      className="p-1.5 rounded-md text-[#737373] hover:text-[#F87171] hover:bg-[#241313] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'usage' && usageReport ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#A3A3A3]">
                Gasto calculado según tarifas estimadas de referencia por millón de tokens (USD).
              </p>
              <div className="flex gap-1 rounded-lg bg-[#121212] border border-[#242424] p-1">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setUsageDays(d)}
                    className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                      usageDays === d ? 'bg-[#242424] text-[#F5F5F5]' : 'text-[#737373]'
                    }`}
                  >
                    {d} días
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Gasto estimado', value: formatUsd(usageReport.metrics.estimatedCostUsd) },
                { label: 'Total solicitudes', value: usageReport.metrics.requests.toLocaleString('es-ES') },
                { label: 'Total tokens', value: usageReport.metrics.totalTokens.toLocaleString('es-ES') },
                { label: 'Tasa de éxito', value: `${usageReport.metrics.successRate}%` },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-[#242424] bg-[#121212] p-4">
                  <p className="text-xs text-[#A3A3A3]">{kpi.label}</p>
                  <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#242424] bg-[#121212] p-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#737373] mb-4">
                  Gasto diario estimado (USD)
                </h3>
                {usageReport.timeline.length === 0 ? (
                  <p className="text-xs text-[#737373] py-10 text-center">Sin consumo en este periodo.</p>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={usageReport.timeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" />
                        <XAxis dataKey="date" tick={{ fill: '#737373', fontSize: 10 }} />
                        <YAxis tick={{ fill: '#737373', fontSize: 10 }} />
                        <Tooltip contentStyle={CHART_TOOLTIP} />
                        <Area
                          type="monotone"
                          dataKey="costUsd"
                          name="USD est."
                          stroke="#E53935"
                          fill="#E53935"
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#242424] bg-[#121212] p-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#737373] mb-4">
                  Tokens por modelo
                </h3>
                {usageReport.byModel.length === 0 ? (
                  <p className="text-xs text-[#737373] py-10 text-center">Sin llamadas registradas.</p>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={usageReport.byModel}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1F1F1F" />
                        <XAxis dataKey="modelId" tick={{ fill: '#737373', fontSize: 10 }} />
                        <YAxis tick={{ fill: '#737373', fontSize: 10 }} />
                        <Tooltip contentStyle={CHART_TOOLTIP} />
                        <Bar dataKey="tokens" name="Tokens" fill="#F5F5F5" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {usageReport.byKey.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#121212]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#242424] text-[#737373]">
                      <th className="px-4 py-3 font-medium">API Key</th>
                      <th className="px-4 py-3 font-medium text-right">Peticiones</th>
                      <th className="px-4 py-3 font-medium text-right">Tokens</th>
                      <th className="px-4 py-3 font-medium text-right">Gasto estimado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242424]">
                    {usageReport.byKey.map((k) => (
                      <tr key={k.keyId}>
                        <td className="px-4 py-3 text-[#F5F5F5] font-mono">{k.label}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#A3A3A3]">{k.requests}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#A3A3A3]">
                          {k.tokens.toLocaleString('es-ES')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F5F5F5]">
                          {formatUsd(k.costUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#121212]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#242424] text-[#737373]">
                    <th className="px-4 py-3 font-medium">Fecha</th>
                    <th className="px-4 py-3 font-medium">Key</th>
                    <th className="px-4 py-3 font-medium">Modelo</th>
                    <th className="px-4 py-3 font-medium text-right">Estado</th>
                    <th className="px-4 py-3 font-medium text-right">Tokens</th>
                    <th className="px-4 py-3 font-medium text-right">USD est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242424]">
                  {usageReport.recentLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[#737373]">
                        Sin registros de llamadas todavía.
                      </td>
                    </tr>
                  ) : (
                    usageReport.recentLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-[#171717]">
                        <td className="px-4 py-2.5 text-[#737373] font-mono tabular-nums">
                          {new Date(l.created_at).toLocaleString('es-ES')}
                        </td>
                        <td className="px-4 py-2.5 text-[#A3A3A3] truncate max-w-[160px]">{l.key_label}</td>
                        <td className="px-4 py-2.5 font-mono text-[#F5F5F5]">{l.model_id}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          <span className={l.status_code >= 400 ? 'text-[#F87171]' : 'text-[#4ADE80]'}>
                            {l.status_code}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#A3A3A3]">
                          {l.total_tokens}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F5F5F5]">
                          {formatUsd(l.estimated_cost_usd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl border border-[#242424] bg-[#121212] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Tarifas de referencia (USD / 1M tokens)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pricing.map((p) => (
                  <div key={p.modelId} className="rounded-lg bg-[#0D0D0D] border border-[#242424] p-3 text-xs">
                    <p className="font-mono text-[#F5F5F5]">{p.modelId}</p>
                    <p className="mt-1 text-[#A3A3A3] tabular-nums">
                      Entrada: <span className="text-[#F5F5F5]">${p.inputPerMillionUsd}</span> · Salida:{' '}
                      <span className="text-[#F5F5F5]">${p.outputPerMillionUsd}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#A3A3A3]">Python</p>
              <CodeBlock code={pythonSnippet} language="python" />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#A3A3A3]">cURL</p>
              <CodeBlock code={curlSnippet} language="bash" />
            </div>
          </div>
        )}
      </div>

      {/* Modal: Nuevo proyecto */}
      <Modal
        open={projModalOpen}
        onClose={() => setProjModalOpen(false)}
        title="Crear proyecto API"
        description="Organiza tus API Keys y gastos por aplicación o entorno."
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Nombre</label>
            <input
              required
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="Ej. Bot de ventas"
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Entorno</label>
            <select
              value={projEnv}
              onChange={(e) => setProjEnv(e.target.value as 'Producción' | 'Desarrollo' | 'Pruebas')}
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
            >
              <option value="Desarrollo">Desarrollo</option>
              <option value="Pruebas">Pruebas</option>
              <option value="Producción">Producción</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Descripción (opcional)</label>
            <input
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Integración interna"
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setProjModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingProj}>
              {savingProj ? 'Creando...' : 'Crear proyecto'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Nueva API Key */}
      <Modal
        open={keyModalOpen}
        onClose={() => setKeyModalOpen(false)}
        title="Generar API Key"
        description={`Límite máximo asignado por admin: ${limits?.maxRateLimitPerMin ?? 30} req/min.`}
      >
        <form onSubmit={handleCreateKey} className="space-y-4">
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Nombre de la clave</label>
            <input
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Ej. Servidor Python"
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">Proyecto</label>
            <select
              value={keyProjectId}
              onChange={(e) => setKeyProjectId(e.target.value)}
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm text-[#F5F5F5]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.environment})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-1">
              Peticiones por minuto (máx. {limits?.maxRateLimitPerMin ?? 30})
            </label>
            <input
              type="number"
              min={1}
              max={limits?.maxRateLimitPerMin ?? 30}
              value={keyRate}
              onChange={(e) => setKeyRate(Number(e.target.value) || 1)}
              className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-sm font-mono tabular-nums text-[#F5F5F5]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A3A3A3] mb-2">Permisos</label>
            <div className="space-y-2">
              {(limits?.allowedScopes ?? []).map((scope) => (
                <label key={scope} className="flex items-center gap-2 text-xs text-[#F5F5F5]">
                  <input
                    type="checkbox"
                    checked={keyScopes.includes(scope)}
                    onChange={(e) => {
                      setKeyScopes((prev) =>
                        e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope),
                      );
                    }}
                    className="accent-[#E53935]"
                  />
                  <span className="font-mono">{scope}</span>
                  <span className="text-[#737373]">{SCOPE_LABELS[scope] ?? ''}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setKeyModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={savingKey || keyScopes.length === 0}
            >
              {savingKey ? 'Generando...' : 'Generar clave'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Clave secreta mostrada una sola vez */}
      <Modal
        open={Boolean(revealedKey)}
        onClose={() => setRevealedKey(null)}
        title="Guarda tu API Key ahora"
        description="Por seguridad solo se almacena cifrada (hash) y no volverá a mostrarse."
      >
        <div className="space-y-4">
          <div className="rounded-lg bg-[#0D0D0D] border border-[#242424] p-3 font-mono text-xs text-[#F5F5F5] break-all">
            {revealedKey}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              onClick={() => {
                if (revealedKey) {
                  void navigator.clipboard.writeText(revealedKey);
                  setCopiedSecret(true);
                }
              }}
            >
              {copiedSecret ? 'Copiada' : 'Copiar clave'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setRevealedKey(null)}>
              Ya la guardé
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
