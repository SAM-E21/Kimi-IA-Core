import {
  BarChart3,
  CheckCircle2,
  RefreshCw,
  Save,
  Search,
  ScrollText,
  Shield,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import type { ToastVariant } from '../../types';

interface AdminUserRow {
  id: string;
  email: string;
  display_name: string;
  role: 'USER' | 'API_USER' | 'ADMIN';
  is_active: boolean;
  created_at: string;
  role_assigned_at?: string | null;
}

interface AdminAccountRow {
  id: string;
  email: string;
  display_name: string;
  role: 'USER' | 'API_USER' | 'ADMIN';
  preferred_model_id: string | null;
  response_style: string;
  is_active: boolean;
  conversations_count: number;
  agents_count: number;
  created_at: string;
}

interface UsageLogRow {
  id: string;
  source: string;
  provider_id: string;
  model_id: string;
  endpoint: string;
  status_code: number;
  latency_ms: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens: number;
  error_message?: string | null;
  created_at: string;
}

interface AuditLogRow {
  id: string;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

interface SystemSettingRow {
  key: string;
  value: unknown;
  description?: string;
  updated_at?: string;
}

interface SecuritySummary {
  adminCount: number;
  activeApiKeys: number;
  revokedApiKeys: number;
  failedRequests: number;
  auditEvents: number;
  envChecks: {
    supabaseConfigured: boolean;
    geminiConfigured: boolean;
    kimiClusterConfigured: boolean;
    bootstrapSecretConfigured: boolean;
    corsRestricted: boolean;
    apiKeyPepperSet: boolean;
  };
}

interface OverviewForUsage {
  metrics: {
    apiRequests: number;
    totalTokens: number;
    avgLatencyMs: number;
    errors: number;
  };
  breakdown: {
    byModel: Array<{ id: string; requests: number; tokens: number }>;
    byEndpoint?: Array<{ id: string; requests: number; tokens: number; errors?: number }>;
    byProject: Array<{ id: string; requests: number; tokens: number }>;
  };
}

const CHART_TOOLTIP_STYLE = {
  backgroundColor: '#151515',
  border: '1px solid #242424',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F5F5F5',
};

export function AdminUsersSystemPage({
  mode,
  onNotify,
}: {
  mode: 'users' | 'roles' | 'accounts' | 'usage' | 'logs' | 'configuration' | 'security' | 'system-logs';
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken, profile } = useAuth();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [accounts, setAccounts] = useState<AdminAccountRow[]>([]);
  const [logs, setLogs] = useState<UsageLogRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [usageOverview, setUsageOverview] = useState<OverviewForUsage | null>(null);
  const [security, setSecurity] = useState<SecuritySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [query, setQuery] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'ok' | 'error'>('all');
  const [auditActionFilter, setAuditActionFilter] = useState('all');

  // Configuration form state
  const [publicReg, setPublicReg] = useState(true);
  const [defaultRateLimit, setDefaultRateLimit] = useState(60);
  const [activeProvider, setActiveProvider] = useState('gemini');

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      if (mode === 'users' || mode === 'roles') {
        const res = await apiRequest<{ users: AdminUserRow[] }>('/api/admin/users', {
          token: accessToken,
        });
        setUsers(res.users);
      } else if (mode === 'accounts') {
        const res = await apiRequest<{ accounts: AdminAccountRow[] }>('/api/admin/accounts', {
          token: accessToken,
        });
        setAccounts(res.accounts);
      } else if (mode === 'usage') {
        const res = await apiRequest<OverviewForUsage>('/api/admin/overview', {
          token: accessToken,
        });
        setUsageOverview(res);
      } else if (mode === 'logs') {
        const res = await apiRequest<{ logs: UsageLogRow[] }>('/api/admin/logs', {
          token: accessToken,
        });
        setLogs(res.logs);
      } else if (mode === 'configuration') {
        const res = await apiRequest<{ settings: SystemSettingRow[] }>('/api/admin/settings', {
          token: accessToken,
        });
        const map = new Map(res.settings.map((s) => [s.key, s.value]));
        setPublicReg(map.get('public_registration_enabled') !== false);
        setDefaultRateLimit(Number(map.get('default_rate_limit_per_min')) || 60);
        if (typeof map.get('active_provider') === 'string') {
          setActiveProvider(String(map.get('active_provider')));
        }
      } else if (mode === 'security') {
        const res = await apiRequest<{ summary: SecuritySummary }>('/api/admin/security-summary', {
          token: accessToken,
        });
        setSecurity(res.summary);
      } else {
        const res = await apiRequest<{ auditLogs: AuditLogRow[] }>('/api/admin/audit-logs', {
          token: accessToken,
        });
        setAuditLogs(res.auditLogs);
      }
    } catch (err) {
      onNotify('Error al cargar datos', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setLoading(false);
    }
  }, [accessToken, mode, onNotify]);

  useEffect(() => {
    setQuery('');
    load();
  }, [load]);

  const handleRoleChange = async (userId: string, nextRole: 'USER' | 'API_USER' | 'ADMIN') => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: { role: nextRole },
        token: accessToken,
      });
      await load();
      onNotify('Rol actualizado', `Nuevo rol: ${nextRole}`, 'success');
    } catch (err) {
      onNotify('No se pudo actualizar el rol', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    try {
      await Promise.all([
        apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: { key: 'public_registration_enabled', value: publicReg },
          token: accessToken,
        }),
        apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: { key: 'default_rate_limit_per_min', value: Number(defaultRateLimit) || 60 },
          token: accessToken,
        }),
        apiRequest('/api/admin/settings', {
          method: 'PUT',
          body: { key: 'active_provider', value: activeProvider },
          token: accessToken,
        }),
      ]);
      onNotify('Configuración global guardada', undefined, 'success');
    } catch (err) {
      onNotify('Error al guardar configuración', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(q) || u.display_name.toLowerCase().includes(q),
    );
  }, [users, query]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((l) => {
      if (logStatusFilter === 'ok' && l.status_code >= 400) return false;
      if (logStatusFilter === 'error' && l.status_code < 400) return false;
      if (
        q &&
        !l.endpoint.toLowerCase().includes(q) &&
        !l.model_id.toLowerCase().includes(q) &&
        !(l.error_message || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, logStatusFilter, query]);

  const auditActions = useMemo(
    () => Array.from(new Set(auditLogs.map((a) => a.action))),
    [auditLogs],
  );
  const filteredAudit = useMemo(() => {
    if (auditActionFilter === 'all') return auditLogs;
    return auditLogs.filter((a) => a.action === auditActionFilter);
  }, [auditLogs, auditActionFilter]);

  const wrapper = (title: string, subtitle: string, body: React.ReactNode, action?: React.ReactNode) => (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              {title}
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {action}
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={load}
              disabled={loading}
            >
              Actualizar
            </Button>
          </div>
        </div>
        {body}
      </div>
    </div>
  );

  // === USAGE ===
  if (mode === 'usage') {
    const byModel = usageOverview?.breakdown.byModel ?? [];
    const byEndpoint = usageOverview?.breakdown.byEndpoint ?? [];
    return wrapper(
      'Usage',
      'Consumo agregado de tokens y volumen de solicitudes por modelo, endpoint y proyecto.',
      loading || !usageOverview ? (
        <p className="text-sm text-[#737373]">Cargando consumo...</p>
      ) : usageOverview.metrics.apiRequests === 0 ? (
        <EmptyState
          icon={<BarChart3 className="w-5 h-5" />}
          title="Sin consumo registrado todavía"
          description="Envía mensajes por el chat o usa /v1/chat/completions para ver el consumo real aquí."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Solicitudes', value: usageOverview.metrics.apiRequests },
              { label: 'Tokens totales', value: usageOverview.metrics.totalTokens },
              { label: 'Latencia media', value: `${usageOverview.metrics.avgLatencyMs} ms` },
              { label: 'Errores', value: usageOverview.metrics.errors },
            ].map((s) => (
              <div key={s.label} className="p-4 rounded-xl bg-[#151515] border border-[#242424]">
                <p className="text-xs text-[#737373]">{s.label}</p>
                <p className="mt-1.5 font-mono text-xl text-[#F5F5F5] tabular-nums">
                  {typeof s.value === 'number' ? s.value.toLocaleString('es-ES') : s.value}
                </p>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
            <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
              Solicitudes por modelo
            </h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byModel}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                  <XAxis dataKey="id" stroke="#737373" fontSize={11} />
                  <YAxis stroke="#737373" fontSize={11} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Bar dataKey="requests" name="Solicitudes" fill="#E53935" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#242424] text-[#737373]">
                  <th className="px-4 py-3 font-medium">Endpoint</th>
                  <th className="px-4 py-3 font-medium text-right">Solicitudes</th>
                  <th className="px-4 py-3 font-medium text-right">Tokens</th>
                  <th className="px-4 py-3 font-medium text-right">Errores</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242424]">
                {byEndpoint.map((ep) => (
                  <tr key={ep.id}>
                    <td className="px-4 py-3 font-mono text-[#F5F5F5]">{ep.id}</td>
                    <td className="px-4 py-3 font-mono text-right text-[#D4D4D4] tabular-nums">
                      {ep.requests}
                    </td>
                    <td className="px-4 py-3 font-mono text-right text-[#A3A3A3] tabular-nums">
                      {ep.tokens.toLocaleString('es-ES')}
                    </td>
                    <td className="px-4 py-3 font-mono text-right tabular-nums">
                      <span className={(ep.errors ?? 0) > 0 ? 'text-[#F87171]' : 'text-[#4ADE80]'}>
                        {ep.errors ?? 0}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ),
    );
  }

  // === LOGS (HTTP usage logs filtrables) ===
  if (mode === 'logs') {
    return wrapper(
      'Logs',
      'Registro detallado de llamadas HTTP de chat y API con latencia, tokens y mensajes de error.',
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#151515] border border-[#242424] w-fit">
            {([
              ['all', 'Todos'],
              ['ok', '2xx OK'],
              ['error', 'Errores'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setLogStatusFilter(v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  logStatusFilter === v
                    ? 'bg-[#242424] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar endpoint, modelo o error..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] placeholder-[#737373]"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#242424] text-[#737373]">
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium">Endpoint</th>
                <th className="px-4 py-3 font-medium">Modelo</th>
                <th className="px-4 py-3 font-medium text-right">Latencia</th>
                <th className="px-4 py-3 font-medium text-right">Tokens</th>
                <th className="px-4 py-3 font-medium text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#737373]">
                    Cargando logs...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#737373]">
                    Sin registros que coincidan con el filtro.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#191919]">
                    <td className="px-4 py-3 font-mono text-[#737373] whitespace-nowrap tabular-nums">
                      {new Date(l.created_at).toLocaleString('es-ES')}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-[#F5F5F5]">{l.endpoint}</p>
                      {l.error_message && (
                        <p className="text-[11px] text-[#FCA5A5] truncate max-w-xs mt-0.5">
                          {l.error_message}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap">
                      {l.provider_id} / {l.model_id}
                    </td>
                    <td className="px-4 py-3 font-mono text-right text-[#A3A3A3] tabular-nums">
                      {l.latency_ms} ms
                    </td>
                    <td className="px-4 py-3 font-mono text-right text-[#D4D4D4] tabular-nums">
                      {l.total_tokens}
                    </td>
                    <td className="px-4 py-3 font-mono text-right tabular-nums">
                      <span className={l.status_code >= 400 ? 'text-[#F87171]' : 'text-[#4ADE80]'}>
                        {l.status_code}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>,
    );
  }

  // === CONFIGURATION ===
  if (mode === 'configuration') {
    return wrapper(
      'Configuration',
      'Ajustes globales del sistema almacenados de forma segura en public.system_settings.',
      <form
        onSubmit={handleSaveConfig}
        className="max-w-3xl rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]"
      >
        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F5F5F5]">Registro público de usuarios</p>
            <p className="text-xs text-[#737373] mt-0.5">
              Permite que nuevos visitantes creen cuenta (siempre con rol USER por defecto).
            </p>
          </div>
          <input
            type="checkbox"
            checked={publicReg}
            onChange={(e) => setPublicReg(e.target.checked)}
            className="w-4 h-4 accent-[#E53935] cursor-pointer"
          />
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#F5F5F5]">Proveedor global activo</p>
            <p className="text-xs text-[#737373] mt-0.5">
              Usado como respaldo si una solicitud no encuentra ruta específica.
            </p>
          </div>
          <select
            value={activeProvider}
            onChange={(e) => setActiveProvider(e.target.value)}
            className="px-3 py-2 text-xs font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-48"
          >
            <option value="gemini">gemini (Google Gemini)</option>
            <option value="kimi">kimi (Kimi IA Cluster)</option>
          </select>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-[#F5F5F5]">Límite base por minuto</p>
            <p className="text-xs text-[#737373] mt-0.5">
              Rate limit sugerido al emitir nuevas API Keys desde el panel.
            </p>
          </div>
          <input
            type="number"
            min={1}
            max={10000}
            value={defaultRateLimit}
            onChange={(e) => setDefaultRateLimit(Number(e.target.value) || 60)}
            className="px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] sm:w-32 tabular-nums"
          />
        </div>

        <div className="p-4 flex justify-end bg-[#111111] rounded-b-xl">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={saving}
            icon={<Save className="w-3.5 h-3.5" />}
          >
            {saving ? 'Guardando...' : 'Guardar configuración'}
          </Button>
        </div>
      </form>,
    );
  }

  // === USERS ===
  if (mode === 'users') {
    return wrapper(
      'Users',
      'Directorio general de usuarios registrados en Supabase Auth y sus fechas de alta.',
      <div className="space-y-4">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre o correo..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] placeholder-[#737373]"
          />
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#242424] text-[#737373]">
                <th className="px-4 py-3 font-medium">Usuario</th>
                <th className="px-4 py-3 font-medium">Correo</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium text-right">Registro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-[#737373]">
                    Cargando usuarios...
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[#191919]">
                    <td className="px-4 py-3 font-medium text-[#F5F5F5]">{u.display_name}</td>
                    <td className="px-4 py-3 text-[#A3A3A3]">{u.email}</td>
                    <td className="px-4 py-3">
                      <span className={u.is_active ? 'text-[#4ADE80]' : 'text-[#737373]'}>
                        {u.is_active ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#737373] tabular-nums">
                      {new Date(u.created_at).toLocaleDateString('es-ES')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>,
    );
  }

  // === ROLES ===
  if (mode === 'roles') {
    const adminCount = users.filter((u) => u.role === 'ADMIN').length;
    const apiUserCount = users.filter((u) => u.role === 'API_USER').length;
    const userCount = users.filter((u) => u.role === 'USER').length;
    return wrapper(
      'Roles',
      'Control de privilegios verificado en servidor: ADMIN, API_USER (solo Portal API) y USER.',
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-1.5">
            <p className="text-xs font-mono text-[#E53935]">ADMIN ({adminCount})</p>
            <p className="text-xs text-[#A3A3A3] leading-relaxed">
              Acceso total a infraestructura, proveedores, modelos, usuarios, límites, logs y chat privado admin.
            </p>
          </div>
          <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-1.5">
            <p className="text-xs font-mono text-[#4ADE80]">API_USER ({apiUserCount})</p>
            <p className="text-xs text-[#A3A3A3] leading-relaxed">
              Solo ve el menú de APIs: crea sus proyectos y API Keys y consulta sus propios gastos bajo los límites del admin.
            </p>
          </div>
          <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-1.5">
            <p className="text-xs font-mono text-[#F5F5F5]">USER ({userCount})</p>
            <p className="text-xs text-[#A3A3A3] leading-relaxed">
              Acceso exclusivo al chat público, historial propio, agentes personales y configuración de su cuenta.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#242424] text-[#737373]">
                <th className="px-4 py-3 font-medium">Correo</th>
                <th className="px-4 py-3 font-medium">Rol actual</th>
                <th className="px-4 py-3 font-medium">Asignado</th>
                <th className="px-4 py-3 font-medium text-right">Cambiar rol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#191919]">
                  <td className="px-4 py-3 text-[#F5F5F5]">{u.email}</td>
                  <td className="px-4 py-3 font-mono">
                    <span
                      className={
                        u.role === 'ADMIN'
                          ? 'text-[#E53935]'
                          : u.role === 'API_USER'
                            ? 'text-[#4ADE80]'
                            : 'text-[#D4D4D4]'
                      }
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#737373] tabular-nums">
                    {u.role_assigned_at ? new Date(u.role_assigned_at).toLocaleDateString('es-ES') : '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.id === profile?.id ? (
                      <span className="text-[#737373]">Tu sesión</span>
                    ) : (
                      <select
                        value={u.role}
                        onChange={(e) =>
                          handleRoleChange(u.id, e.target.value as 'USER' | 'API_USER' | 'ADMIN')
                        }
                        className="px-2.5 py-1 text-xs font-mono rounded-md bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] cursor-pointer"
                      >
                        <option value="USER">USER</option>
                        <option value="API_USER">API_USER</option>
                        <option value="ADMIN">ADMIN</option>
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>,
    );
  }

  // === ACCOUNTS ===
  if (mode === 'accounts') {
    return wrapper(
      'Accounts',
      'Actividad y preferencias por cuenta: conversaciones guardadas, agentes propios y estilo de respuesta.',
      <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#242424] text-[#737373]">
              <th className="px-4 py-3 font-medium">Cuenta</th>
              <th className="px-4 py-3 font-medium">Estilo</th>
              <th className="px-4 py-3 font-medium">Modelo preferido</th>
              <th className="px-4 py-3 font-medium text-right">Conversaciones</th>
              <th className="px-4 py-3 font-medium text-right">Agentes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#242424]">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#737373]">
                  Cargando cuentas...
                </td>
              </tr>
            ) : (
              accounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-[#191919]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#F5F5F5]">{acc.display_name}</p>
                    <p className="text-[#737373]">{acc.email}</p>
                  </td>
                  <td className="px-4 py-3 text-[#A3A3A3] capitalize">{acc.response_style}</td>
                  <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                    {acc.preferred_model_id || 'Por defecto'}
                  </td>
                  <td className="px-4 py-3 font-mono text-right text-[#F5F5F5] tabular-nums">
                    {acc.conversations_count}
                  </td>
                  <td className="px-4 py-3 font-mono text-right text-[#F5F5F5] tabular-nums">
                    {acc.agents_count}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>,
    );
  }

  // === SECURITY ===
  if (mode === 'security') {
    const checks = security
      ? [
          {
            label: 'Supabase Auth y Service Role configurados',
            ok: security.envChecks.supabaseConfigured,
            detail: 'Requerido para RLS, sesiones y validación de roles.',
          },
          {
            label: 'Clave de proveedor Google Gemini presente',
            ok: security.envChecks.geminiConfigured,
            detail: 'Inyectada solo en servidor (GEMINI_API_KEY).',
          },
          {
            label: 'ADMIN_BOOTSTRAP_SECRET configurado',
            ok: security.envChecks.bootstrapSecretConfigured,
            detail: 'Opcional si ya inicializaste tu primer ADMIN por SQL.',
          },
          {
            label: 'Lista blanca CORS restringida',
            ok: security.envChecks.corsRestricted,
            detail: 'Define CORS_ALLOWED_ORIGINS en producción.',
          },
          {
            label: 'API_KEY_PEPPER configurado',
            ok: security.envChecks.apiKeyPepperSet,
            detail: 'Refuerza el hash HMAC/SHA-256 de las API Keys.',
          },
        ]
      : [];

    return wrapper(
      'Security',
      'Estado real de controles de seguridad, credenciales del entorno y exposición de API Keys.',
      loading || !security ? (
        <p className="text-sm text-[#737373]">Evaluando seguridad...</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Administradores', value: security.adminCount },
              { label: 'Keys activas', value: security.activeApiKeys },
              { label: 'Keys revocadas', value: security.revokedApiKeys },
              { label: 'Peticiones fallidas', value: security.failedRequests },
              { label: 'Eventos auditados', value: security.auditEvents },
            ].map((s) => (
              <div key={s.label} className="p-4 rounded-xl bg-[#151515] border border-[#242424]">
                <p className="text-xs text-[#737373]">{s.label}</p>
                <p className="mt-1.5 font-mono text-xl text-[#F5F5F5] tabular-nums">{s.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]">
            {checks.map((c) => (
              <div key={c.label} className="p-4 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  {c.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-sm font-medium text-[#F5F5F5]">{c.label}</p>
                    <p className="text-xs text-[#737373] mt-0.5">{c.detail}</p>
                  </div>
                </div>
                <span className={`text-xs font-mono shrink-0 ${c.ok ? 'text-[#4ADE80]' : 'text-[#FBBF24]'}`}>
                  {c.ok ? 'OK' : 'Opcional / revisar'}
                </span>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-[#111111] border border-[#242424] flex items-start gap-3 text-xs text-[#A3A3A3]">
            <Shield className="w-4 h-4 text-[#E53935] shrink-0 mt-0.5" />
            <span>
              Todas las API Keys se almacenan exclusivamente mediante hash unidireccional en{' '}
              <span className="font-mono text-[#D4D4D4]">public.api_keys</span>, la validación de rol ADMIN ocurre en el servidor y las tablas de usuarios están aisladas por políticas RLS en PostgreSQL.
            </span>
          </div>
        </div>
      ),
    );
  }

  // === SYSTEM LOGS (admin_audit_logs) ===
  return wrapper(
    'System logs',
    'Auditoría inmutable de acciones privilegiadas ejecutadas por administradores.',
    <div className="space-y-4">
      {auditActions.length > 0 && (
        <select
          value={auditActionFilter}
          onChange={(e) => setAuditActionFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-mono rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5]"
        >
          <option value="all">Todas las acciones ({auditLogs.length})</option>
          {auditActions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>
      )}

      {loading ? (
        <p className="text-sm text-[#737373]">Cargando auditoría...</p>
      ) : filteredAudit.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="w-5 h-5" />}
          title="Sin eventos de auditoría todavía"
          description="Aquí quedarán registrados cambios de modelos, proveedores, roles, configuración y emisión/revocación de API Keys."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#242424] text-[#737373]">
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium">Acción</th>
                <th className="px-4 py-3 font-medium">Actor</th>
                <th className="px-4 py-3 font-medium">Objetivo</th>
                <th className="px-4 py-3 font-medium">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]">
              {filteredAudit.map((a) => (
                <tr key={a.id} className="hover:bg-[#191919]">
                  <td className="px-4 py-3 font-mono text-[#737373] whitespace-nowrap tabular-nums">
                    {new Date(a.created_at).toLocaleString('es-ES')}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#F5F5F5] whitespace-nowrap">
                    {a.action}
                  </td>
                  <td className="px-4 py-3 text-[#A3A3A3] whitespace-nowrap">
                    {a.actor_email ?? 'sistema'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#A3A3A3] whitespace-nowrap">
                    {a.target_type} {a.target_id ? `· ${a.target_id.slice(0, 8)}` : ''}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[#737373] max-w-xs truncate">
                    {a.metadata ? JSON.stringify(a.metadata) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>,
  );
}
