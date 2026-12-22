import { Activity, BarChart3, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';

interface BreakdownItem {
  id: string;
  requests: number;
  tokens: number;
  avgLatencyMs?: number;
  errors?: number;
}

interface OverviewResponse {
  metrics: {
    registeredUsers: number;
    activeUsersEstimate: number;
    conversations: number;
    agentsCreated: number;
    activeApiKeys: number;
    projects: number;
    apiRequests: number;
    totalTokens: number;
    avgLatencyMs: number;
    errors: number;
    successRate?: number;
  };
  breakdown: {
    byProvider: BreakdownItem[];
    byModel: BreakdownItem[];
    byProject: BreakdownItem[];
    bySource?: Array<{ id: string; requests: number; tokens: number }>;
    byEndpoint?: BreakdownItem[];
    timeline?: Array<{ date: string; requests: number; tokens: number; errors: number }>;
  };
  services?: {
    supabaseConfigured: boolean;
    geminiConfigured: boolean;
    kimiClusterConfigured: boolean;
    activeProvider: string;
    defaultModel: string;
  };
}

interface ActivityEvent {
  id: string;
  category: 'api' | 'chat' | 'admin' | 'agent';
  title: string;
  detail: string;
  status: 'ok' | 'error' | 'info';
  created_at: string;
}

const CHART_TOOLTIP_STYLE = {
  backgroundColor: '#151515',
  border: '1px solid #242424',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F5F5F5',
};

export function AdminDashboardPage({
  mode = 'dashboard',
}: {
  mode?: 'dashboard' | 'activity' | 'statistics';
}) {
  const { accessToken } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activityFilter, setActivityFilter] = useState<'all' | 'api' | 'chat' | 'agent' | 'admin'>('all');
  const [activityQuery, setActivityQuery] = useState('');

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      if (mode === 'activity') {
        const res = await apiRequest<{ events: ActivityEvent[] }>('/api/admin/activity', {
          token: accessToken,
        });
        setEvents(res.events);
      } else {
        const res = await apiRequest<OverviewResponse>('/api/admin/overview', {
          token: accessToken,
        });
        setData(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar datos.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, mode]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredEvents = useMemo(() => {
    const q = activityQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (activityFilter !== 'all' && ev.category !== activityFilter) return false;
      if (q && !ev.title.toLowerCase().includes(q) && !ev.detail.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [events, activityFilter, activityQuery]);

  if (mode === 'activity') {
    const categoryLabels: Record<ActivityEvent['category'], string> = {
      api: 'API',
      chat: 'Chat',
      agent: 'Agente',
      admin: 'Admin',
    };
    const statusText: Record<ActivityEvent['status'], { label: string; cls: string }> = {
      ok: { label: 'OK', cls: 'text-[#4ADE80]' },
      error: { label: 'Error', cls: 'text-[#F87171]' },
      info: { label: 'Evento', cls: 'text-[#A3A3A3]' },
    };

    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Actividad global
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Flujo cronológico de conversaciones, llamadas API, agentes y cambios administrativos.
              </p>
            </div>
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#151515] border border-[#242424] w-fit">
              {(['all', 'api', 'chat', 'agent', 'admin'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActivityFilter(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activityFilter === tab
                      ? 'bg-[#242424] text-[#F5F5F5]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {tab === 'all' ? 'Todo' : categoryLabels[tab]}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={activityQuery}
                onChange={(e) => setActivityQuery(e.target.value)}
                placeholder="Filtrar eventos..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#3A3A3A] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-lg bg-[#1E1212] border border-[#4B2121] text-sm text-[#FCA5A5]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          ) : filteredEvents.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-5 h-5" />}
              title="Sin eventos para mostrar"
              description="Cuando haya actividad en el chat, en la API o en el panel administrativo aparecerá aquí en orden cronológico."
            />
          ) : (
            <div className="rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]">
              {filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#191919]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-[#E53935]">{categoryLabels[ev.category]}</span>
                      <span aria-hidden="true" className="text-[#525252]">·</span>
                      <span className="font-medium text-[#F5F5F5] truncate">{ev.title}</span>
                    </div>
                    <p className="text-xs text-[#A3A3A3] truncate">{ev.detail}</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs shrink-0">
                    <span className={`font-mono ${statusText[ev.status].cls}`}>
                      {statusText[ev.status].label}
                    </span>
                    <span className="font-mono text-[#737373] tabular-nums">
                      {new Date(ev.created_at).toLocaleString('es-ES')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'statistics') {
    const timeline = data?.breakdown.timeline ?? [];
    const byModel = data?.breakdown.byModel ?? [];
    const byProvider = data?.breakdown.byProvider ?? [];
    const bySource = data?.breakdown.bySource ?? [];
    const byEndpoint = data?.breakdown.byEndpoint ?? [];

    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
                Estadísticas
              </h2>
              <p className="mt-1 text-sm text-[#A3A3A3]">
                Rendimiento, consumo de tokens, latencia promedio y distribución por origen y modelo.
              </p>
            </div>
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

          {error && (
            <div className="p-4 rounded-lg bg-[#1E1212] border border-[#4B2121] text-sm text-[#FCA5A5]">
              {error}
            </div>
          )}

          {loading || !data ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Skeleton className="h-64 w-full rounded-xl" />
              <Skeleton className="h-64 w-full rounded-xl" />
            </div>
          ) : data.metrics.apiRequests === 0 ? (
            <EmptyState
              icon={<BarChart3 className="w-5 h-5" />}
              title="Aún no hay suficientes datos para graficar"
              description="Las gráficas de tokens, latencia y errores se llenarán automáticamente con el uso real del chat y la API /v1."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Tasa de éxito', value: `${data.metrics.successRate ?? 100}%` },
                  { label: 'Latencia media', value: `${data.metrics.avgLatencyMs} ms` },
                  {
                    label: 'Tokens / solicitud',
                    value: Math.round(
                      data.metrics.totalTokens / Math.max(1, data.metrics.apiRequests),
                    ).toLocaleString('es-ES'),
                  },
                  { label: 'Errores totales', value: data.metrics.errors.toLocaleString('es-ES') },
                ].map((kpi) => (
                  <div key={kpi.label} className="p-4 rounded-xl bg-[#151515] border border-[#242424]">
                    <p className="text-xs text-[#737373]">{kpi.label}</p>
                    <p className="mt-1.5 font-mono text-xl text-[#F5F5F5] tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                      Tokens por modelo
                    </h3>
                    <p className="text-xs text-[#737373]">Consumo acumulado en últimas 500 solicitudes</p>
                  </div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={byModel}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                        <XAxis dataKey="id" stroke="#737373" fontSize={11} />
                        <YAxis stroke="#737373" fontSize={11} />
                        <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                        <Bar dataKey="tokens" name="Tokens" fill="#E53935" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                      Latencia promedio por proveedor (ms)
                    </h3>
                    <p className="text-xs text-[#737373]">Tiempo medio de respuesta del adaptador</p>
                  </div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={byProvider}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                        <XAxis dataKey="id" stroke="#737373" fontSize={11} />
                        <YAxis stroke="#737373" fontSize={11} />
                        <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                        <Bar
                          dataKey="avgLatencyMs"
                          name="Latencia (ms)"
                          fill="#F5F5F5"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-3">
                  <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                    Tráfico por canal
                  </h3>
                  <div className="divide-y divide-[#242424] text-xs">
                    {bySource.map((src) => (
                      <div key={src.id} className="py-2.5 flex items-center justify-between">
                        <span className="font-mono text-[#D4D4D4]">{src.id}</span>
                        <span className="font-mono text-[#A3A3A3] tabular-nums">
                          {src.requests} req · {src.tokens.toLocaleString('es-ES')} tok
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-2 p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-3 overflow-x-auto">
                  <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                    Rendimiento por endpoint
                  </h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#242424] text-[#737373]">
                        <th className="py-2 pr-3 font-medium">Endpoint</th>
                        <th className="py-2 px-3 font-medium text-right">Solicitudes</th>
                        <th className="py-2 px-3 font-medium text-right">Latencia</th>
                        <th className="py-2 pl-3 font-medium text-right">Errores</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#242424]">
                      {byEndpoint.map((ep) => (
                        <tr key={ep.id}>
                          <td className="py-2.5 pr-3 font-mono text-[#F5F5F5]">{ep.id}</td>
                          <td className="py-2.5 px-3 font-mono text-right text-[#D4D4D4] tabular-nums">
                            {ep.requests}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-right text-[#A3A3A3] tabular-nums">
                            {ep.avgLatencyMs ?? 0} ms
                          </td>
                          <td className="py-2.5 pl-3 font-mono text-right tabular-nums">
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

              {timeline.length > 0 && (
                <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
                  <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                    Evolución diaria de solicitudes
                  </h3>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={timeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                        <XAxis dataKey="date" stroke="#737373" fontSize={11} />
                        <YAxis stroke="#737373" fontSize={11} />
                        <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                        <Area
                          type="monotone"
                          dataKey="requests"
                          name="Solicitudes"
                          stroke="#E53935"
                          fill="#E53935"
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // mode === 'dashboard'
  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Resumen ejecutivo
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Estado general de la plataforma Kimi IA Core y consumo en tiempo real desde Supabase.
            </p>
          </div>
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

        {error && (
          <div className="p-4 rounded-lg bg-[#1E1212] border border-[#4B2121] text-sm text-[#FCA5A5]">
            {error}
          </div>
        )}

        {loading || !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-7 w-16" />
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                { label: 'Usuarios registrados', value: data.metrics.registeredUsers },
                { label: 'Conversaciones', value: data.metrics.conversations },
                { label: 'Agentes creados', value: data.metrics.agentsCreated },
                { label: 'Solicitudes totales', value: data.metrics.apiRequests },
                { label: 'Tokens consumidos', value: data.metrics.totalTokens },
              ].map((kpi) => (
                <div key={kpi.label} className="p-5 rounded-xl bg-[#151515] border border-[#242424]">
                  <p className="text-xs text-[#737373]">{kpi.label}</p>
                  <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
                    {kpi.value.toLocaleString('es-ES')}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                    Actividad diaria
                  </h3>
                  <span className="text-xs font-mono text-[#737373] tabular-nums">
                    Éxito {data.metrics.successRate ?? 100}% · {data.metrics.avgLatencyMs} ms
                  </span>
                </div>
                {(data.breakdown.timeline ?? []).length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#737373]">
                    Sin solicitudes registradas todavía.
                  </p>
                ) : (
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.breakdown.timeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#242424" />
                        <XAxis dataKey="date" stroke="#737373" fontSize={11} />
                        <YAxis stroke="#737373" fontSize={11} />
                        <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                        <Area
                          type="monotone"
                          dataKey="requests"
                          name="Solicitudes"
                          stroke="#E53935"
                          fill="#E53935"
                          fillOpacity={0.14}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-3">
                <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                  Estado de infraestructura
                </h3>
                <div className="divide-y divide-[#242424] text-xs">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#A3A3A3]">Base de datos</span>
                    <span className={data.services?.supabaseConfigured ? 'text-[#4ADE80]' : 'text-[#F87171]'}>
                      {data.services?.supabaseConfigured ? 'Conectada' : 'Pendiente'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#A3A3A3]">Google Gemini</span>
                    <span className={data.services?.geminiConfigured ? 'text-[#4ADE80]' : 'text-[#737373]'}>
                      {data.services?.geminiConfigured ? 'Clave presente' : 'Sin clave'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#A3A3A3]">Kimi IA Cluster</span>
                    <span className={data.services?.kimiClusterConfigured ? 'text-[#4ADE80]' : 'text-[#737373]'}>
                      {data.services?.kimiClusterConfigured ? 'Conectado' : 'En roadmap'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#A3A3A3]">API Keys activas</span>
                    <span className="font-mono text-[#F5F5F5] tabular-nums">
                      {data.metrics.activeApiKeys}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#A3A3A3]">Proyectos activos</span>
                    <span className="font-mono text-[#F5F5F5] tabular-nums">
                      {data.metrics.projects}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[
                { title: 'Modelos más utilizados', items: data.breakdown.byModel },
                { title: 'Consumo por proyecto', items: data.breakdown.byProject },
              ].map((panel) => (
                <div
                  key={panel.title}
                  className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-3"
                >
                  <h3 className="font-display text-sm font-semibold text-[#F5F5F5]">
                    {panel.title}
                  </h3>
                  {panel.items.length === 0 ? (
                    <p className="text-xs text-[#737373]">Sin datos registrados todavía.</p>
                  ) : (
                    <div className="divide-y divide-[#242424]">
                      {panel.items.map((item) => (
                        <div
                          key={item.id}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono text-[#D4D4D4] truncate">{item.id}</span>
                          <span className="font-mono text-[#A3A3A3] tabular-nums shrink-0">
                            {item.requests} req · {item.tokens.toLocaleString('es-ES')} tok
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
