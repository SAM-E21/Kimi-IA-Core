import { AlertTriangle, Check, Copy, FolderKanban, KeyRound, Plus, ShieldOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { CodeBlock } from '../../components/ui/CodeBlock';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import type { ToastVariant } from '../../types';

interface AdminProject {
  id: string;
  name: string;
  slug: string;
  description: string;
  environment: 'Producción' | 'Desarrollo' | 'Pruebas';
  status: string;
  created_at?: string;
}

interface AdminApiKey {
  id: string;
  name: string;
  key_prefix: string;
  project_id: string;
  permissions: string[];
  rate_limit_per_min: number;
  status: 'active' | 'revoked';
  created_at: string;
  last_used_at: string | null;
}

interface OverviewMini {
  metrics: {
    activeApiKeys: number;
    projects: number;
    apiRequests: number;
    errors: number;
    avgLatencyMs: number;
  };
  services?: {
    geminiConfigured: boolean;
    activeProvider: string;
  };
}

interface EndpointSpec {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  scope: string;
  summary: string;
  notes: string;
  requestExample?: string;
  responseExample: string;
}

export function AdminApiPage({
  mode,
  onNotify,
}: {
  mode: 'api-overview' | 'api-keys' | 'projects' | 'endpoints';
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken } = useAuth();
  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [keys, setKeys] = useState<AdminApiKey[]>([]);
  const [overview, setOverview] = useState<OverviewMini | null>(null);
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AdminApiKey | null>(null);

  const [docLang, setDocLang] = useState<'curl' | 'js' | 'python'>('curl');
  const [activeEndpointId, setActiveEndpointId] = useState<string>('chat');

  const [keyName, setKeyName] = useState('');
  const [keyProjectId, setKeyProjectId] = useState('');
  const [keyRate, setKeyRate] = useState(60);
  const [keyPerms, setKeyPerms] = useState<string[]>(['chat:write', 'models:read']);

  const [projName, setProjName] = useState('');
  const [projSlug, setProjSlug] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projEnv, setProjEnv] = useState<'Producción' | 'Desarrollo' | 'Pruebas'>('Desarrollo');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://tu-dominio.com';

  const endpointSpecs: EndpointSpec[] = [
    {
      id: 'chat',
      method: 'POST',
      path: '/v1/chat/completions',
      scope: 'chat:write',
      summary: 'Inferencia estándar agnóstica de proveedor.',
      notes: 'Usa alias lógicos como "core/general" o "core/fast" para cambiar de proveedor sin modificar tu aplicación cliente.',
      requestExample: JSON.stringify(
        {
          model: 'core/general',
          messages: [
            { role: 'system', content: 'Responde de forma breve.' },
            { role: 'user', content: 'Hola Kimi IA Core' },
          ],
        },
        null,
        2,
      ),
      responseExample: JSON.stringify(
        {
          id: 'kimi_cmpl_1766439200',
          object: 'chat.completion',
          model: 'core/general',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '¡Hola! ¿En qué puedo ayudarte?' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 18, completion_tokens: 9, total_tokens: 27 },
        },
        null,
        2,
      ),
    },
    {
      id: 'models',
      method: 'GET',
      path: '/v1/models',
      scope: 'models:read',
      summary: 'Lista los alias de modelos habilitados.',
      notes: 'Devuelve únicamente los modelos activos en Supabase (is_enabled = true) con su api_id, categoría y ventana de contexto.',
      responseExample: JSON.stringify(
        {
          object: 'list',
          data: [
            {
              id: 'core/general',
              object: 'model',
              name: 'Kimi Core General',
              origin: 'external',
              category: 'Conversación',
              context_window: '128K',
              status: 'available',
            },
          ],
        },
        null,
        2,
      ),
    },
    {
      id: 'usage',
      method: 'GET',
      path: '/v1/usage',
      scope: 'usage:read',
      summary: 'Consumo filtrado por el proyecto de la API Key.',
      notes: 'Cada clave solo puede leer las métricas de su propio project_id. Incluye las últimas 50 solicitudes registradas.',
      responseExample: JSON.stringify(
        {
          project_id: 'uuid-del-proyecto',
          summary: { requests: 42, total_tokens: 12840, errors: 0 },
          recent: [
            {
              model_id: 'kimi-core-general',
              endpoint: 'POST /v1/chat/completions',
              status_code: 200,
              latency_ms: 680,
              total_tokens: 310,
            },
          ],
        },
        null,
        2,
      ),
    },
    {
      id: 'agent',
      method: 'POST',
      path: '/v1/agents/chat',
      scope: 'chat:write',
      summary: 'Ejecuta un agente personalizado por su UUID.',
      notes: 'Aplica automáticamente la personalidad, instrucciones y modelo predeterminado del agente almacenado en Supabase.',
      requestExample: JSON.stringify(
        {
          agent_id: 'uuid-del-agente',
          message: 'Resume este texto en 3 puntos.',
        },
        null,
        2,
      ),
      responseExample: JSON.stringify(
        {
          agent_id: 'uuid-del-agente',
          model: 'core/general',
          reply: '1. ...\n2. ...\n3. ...',
          usage: { prompt_tokens: 45, completion_tokens: 60, total_tokens: 105 },
        },
        null,
        2,
      ),
    },
  ];

  const quickSnippets: Record<'curl' | 'js' | 'python', { lang: string; file: string; code: string }> = {
    curl: {
      lang: 'bash',
      file: 'cURL',
      code: `curl -X POST ${origin}/v1/chat/completions \\
  -H "Authorization: Bearer km_live_TU_CLAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "core/general",
    "messages": [{ "role": "user", "content": "Hola Kimi IA Core" }]
  }'`,
    },
    js: {
      lang: 'javascript',
      file: 'JavaScript (fetch)',
      code: `const res = await fetch("${origin}/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": "Bearer km_live_TU_CLAVE",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    model: "core/general",
    messages: [{ role: "user", content: "Hola Kimi IA Core" }]
  })
});
const data = await res.json();
console.log(data.choices[0].message.content);`,
    },
    python: {
      lang: 'python',
      file: 'Python (requests)',
      code: `import requests

res = requests.post(
    "${origin}/v1/chat/completions",
    headers={
        "Authorization": "Bearer km_live_TU_CLAVE",
        "Content-Type": "application/json",
    },
    json={
        "model": "core/general",
        "messages": [{"role": "user", "content": "Hola Kimi IA Core"}],
    },
)
print(res.json()["choices"][0]["message"]["content"])`,
    },
  };

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const [pRes, kRes, oRes] = await Promise.all([
        apiRequest<{ projects: AdminProject[] }>('/api/admin/projects', { token: accessToken }),
        apiRequest<{ apiKeys: AdminApiKey[] }>('/api/admin/api-keys', { token: accessToken }),
        apiRequest<OverviewMini>('/api/admin/overview', { token: accessToken }),
      ]);
      setProjects(pRes.projects);
      setKeys(kRes.apiKeys);
      setOverview(oRes);
      if (!keyProjectId && pRes.projects[0]) {
        setKeyProjectId(pRes.projects[0].id);
      }
    } catch (err) {
      onNotify('Error al cargar APIs', err instanceof Error ? err.message : undefined, 'error');
    }
  }, [accessToken, keyProjectId, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    try {
      const res = await apiRequest<{ apiKey: AdminApiKey; secretOnce: string }>(
        '/api/admin/api-keys',
        {
          method: 'POST',
          body: {
            name: keyName.trim(),
            project_id: keyProjectId,
            permissions: keyPerms,
            rate_limit_per_min: Number(keyRate) || 60,
          },
          token: accessToken,
        },
      );
      setKeys((prev) => [res.apiKey, ...prev]);
      setCreateKeyOpen(false);
      setKeyName('');
      setCopied(false);
      setRevealed(res.secretOnce);
      onNotify('API Key generada', 'Guardada en base de datos mediante hash seguro.', 'success');
    } catch (err) {
      onNotify('Error al crear API Key', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleRevoke = async (k: AdminApiKey) => {
    if (!accessToken) return;
    try {
      await apiRequest(`/api/admin/api-keys/${k.id}/revoke`, {
        method: 'POST',
        token: accessToken,
      });
      await load();
      onNotify('API Key revocada', k.key_prefix, 'info');
    } catch (err) {
      onNotify('Error al revocar', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    try {
      const res = await apiRequest<{ project: AdminProject }>('/api/admin/projects', {
        method: 'POST',
        body: {
          name: projName.trim(),
          slug: projSlug.trim(),
          description: projDesc.trim(),
          environment: projEnv,
        },
        token: accessToken,
      });
      setProjects((prev) => [res.project, ...prev]);
      setCreateProjOpen(false);
      setProjName('');
      setProjSlug('');
      setProjDesc('');
      onNotify('Proyecto creado', res.project.name, 'success');
    } catch (err) {
      onNotify('Error al crear proyecto', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const selectedSpec = endpointSpecs.find((s) => s.id === activeEndpointId) ?? endpointSpecs[0];
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              {mode === 'api-overview'
                ? 'API Overview'
                : mode === 'projects'
                  ? 'Projects'
                  : mode === 'endpoints'
                    ? 'Endpoints'
                    : 'API Keys'}
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              {mode === 'api-overview'
                ? 'Resumen del gateway /v1, autenticación con claves API y guía rápida de integración.'
                : mode === 'endpoints'
                  ? 'Especificación de rutas REST, permisos requeridos y ejemplos de petición/respuesta.'
                  : mode === 'projects'
                    ? 'Organiza tus aplicaciones internas y externas para aislar límites y consumo.'
                    : 'Las claves se generan criptográficamente y solo se almacena su hash SHA-256 en PostgreSQL.'}
            </p>
          </div>

          {mode === 'api-keys' && (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => setCreateKeyOpen(true)}
              disabled={projects.length === 0}
            >
              Nueva API Key
            </Button>
          )}
          {mode === 'projects' && (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => setCreateProjOpen(true)}
            >
              Nuevo proyecto
            </Button>
          )}
        </div>

        {/* === API OVERVIEW (con guía rápida de uso) === */}
        {mode === 'api-overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Base URL', value: `${origin}/v1`, mono: true },
                { label: 'API Keys activas', value: String(overview?.metrics.activeApiKeys ?? 0), mono: true },
                { label: 'Proyectos', value: String(overview?.metrics.projects ?? projects.length), mono: true },
                { label: 'Solicitudes totales', value: String(overview?.metrics.apiRequests ?? 0), mono: true },
              ].map((stat) => (
                <div key={stat.label} className="p-4 rounded-xl bg-[#151515] border border-[#242424]">
                  <p className="text-xs text-[#737373]">{stat.label}</p>
                  <p className="mt-1.5 font-mono text-sm text-[#F5F5F5] truncate tabular-nums">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="p-6 rounded-xl bg-[#151515] border border-[#242424] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#F5F5F5]">
                    Cómo usar tu API en 3 pasos
                  </h3>
                  <p className="text-xs text-[#A3A3A3] mt-0.5">
                    1) Crea un proyecto · 2) Genera una API Key con scope <span className="font-mono text-[#D4D4D4]">chat:write</span> · 3) Envía la cabecera <span className="font-mono text-[#D4D4D4]">Authorization: Bearer km_live_...</span>
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0D0D] border border-[#242424] w-fit">
                  {([
                    ['curl', 'cURL'],
                    ['js', 'JavaScript'],
                    ['python', 'Python'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDocLang(id)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        docLang === id
                          ? 'bg-[#242424] text-[#F5F5F5]'
                          : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <CodeBlock
                language={quickSnippets[docLang].lang}
                filename={quickSnippets[docLang].file}
                code={quickSnippets[docLang].code}
              />

              <p className="text-xs text-[#737373] leading-relaxed">
                Nota: Los endpoints <span className="font-mono text-[#A3A3A3]">/v1/models</span>,{' '}
                <span className="font-mono text-[#A3A3A3]">/v1/usage</span>,{' '}
                <span className="font-mono text-[#A3A3A3]">/v1/chat/completions</span> y{' '}
                <span className="font-mono text-[#A3A3A3]">/v1/agents/chat</span> ya están operativos y protegidos por API Key con validación SHA-256 y rate limiting. Para que la generación de texto responda sin error 401, asegúrate de que <span className="font-mono text-[#A3A3A3]">GEMINI_API_KEY</span> sea válida en Settings → Secrets.
              </p>
            </div>
          </div>
        )}

        {/* === ENDPOINTS (referencia interactiva detallada) === */}
        {mode === 'endpoints' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 rounded-xl border border-[#242424] bg-[#151515] divide-y divide-[#242424]">
              {endpointSpecs.map((ep) => {
                const active = ep.id === selectedSpec.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => setActiveEndpointId(ep.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                      active ? 'bg-[#1D1D1D]' : 'hover:bg-[#191919]'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className={ep.method === 'POST' ? 'text-[#E53935]' : 'text-[#4ADE80]'}>
                        {ep.method}
                      </span>
                      <span className="text-[#F5F5F5] truncate">{ep.path}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#A3A3A3]">{ep.summary}</p>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-8 p-6 rounded-xl border border-[#242424] bg-[#151515] space-y-5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
                  <span className={selectedSpec.method === 'POST' ? 'text-[#E53935]' : 'text-[#4ADE80]'}>
                    {selectedSpec.method}
                  </span>
                  <span className="text-[#F5F5F5]">{selectedSpec.path}</span>
                  <span aria-hidden="true" className="text-[#525252]">·</span>
                  <span className="text-xs text-[#A3A3A3]">Scope: {selectedSpec.scope}</span>
                </div>
                <p className="text-sm text-[#A3A3A3] leading-relaxed">{selectedSpec.notes}</p>
              </div>

              <div className="text-xs text-[#A3A3A3] space-y-1 border-t border-[#242424] pt-4">
                <p className="text-[#F5F5F5] font-medium">Cabeceras obligatorias</p>
                <p className="font-mono">Authorization: Bearer km_live_...</p>
                {selectedSpec.method === 'POST' && (
                  <p className="font-mono">Content-Type: application/json</p>
                )}
              </div>

              {selectedSpec.requestExample && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#F5F5F5]">Cuerpo de la solicitud (JSON)</p>
                  <CodeBlock
                    language="json"
                    filename="request.json"
                    code={selectedSpec.requestExample}
                  />
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#F5F5F5]">Respuesta esperada (200 OK)</p>
                <CodeBlock
                  language="json"
                  filename="response.json"
                  code={selectedSpec.responseExample}
                />
              </div>

              <div className="text-xs text-[#737373] border-t border-[#242424] pt-4">
                Errores comunes: <span className="font-mono text-[#A3A3A3]">401</span> clave inválida o faltante ·{' '}
                <span className="font-mono text-[#A3A3A3]">403</span> scope insuficiente ·{' '}
                <span className="font-mono text-[#A3A3A3]">429</span> límite por minuto excedido ·{' '}
                <span className="font-mono text-[#A3A3A3]">502</span> error del proveedor aguas arriba.
              </div>
            </div>
          </div>
        )}

        {/* === PROJECTS === */}
        {mode === 'projects' &&
          (projects.length === 0 ? (
            <EmptyState
              icon={<FolderKanban className="w-5 h-5" />}
              title="Sin proyectos registrados"
              description="Crea un proyecto para poder emitir API Keys y medir su consumo por separado."
              actionLabel="Nuevo proyecto"
              onAction={() => setCreateProjOpen(true)}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((p) => {
                const projectKeysCount = keys.filter(
                  (k) => k.project_id === p.id && k.status === 'active',
                ).length;
                return (
                  <div key={p.id} className="p-5 rounded-xl bg-[#151515] border border-[#242424] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-[#F5F5F5]">{p.name}</h3>
                      <span className="text-xs text-[#A3A3A3] whitespace-nowrap">{p.environment}</span>
                    </div>
                    <p className="text-xs text-[#737373] font-mono">{p.slug}</p>
                    <p className="text-sm text-[#A3A3A3] leading-relaxed">
                      {p.description || 'Sin descripción.'}
                    </p>
                    <div className="pt-3 border-t border-[#242424] flex items-center justify-between text-xs text-[#737373]">
                      <span>{p.status === 'active' ? 'Activo' : 'Pausado'}</span>
                      <span className="font-mono tabular-nums">{projectKeysCount} keys activas</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

        {/* === API KEYS === */}
        {mode === 'api-keys' &&
          (keys.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="w-5 h-5" />}
              title="Aún no has emitido API Keys"
              description="Genera tu primera clave para conectar aplicaciones externas o proyectos internos al gateway /v1."
              actionLabel={projects.length > 0 ? 'Nueva API Key' : undefined}
              onAction={projects.length > 0 ? () => setCreateKeyOpen(true) : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#242424] text-[#737373]">
                    <th className="px-4 py-3 font-medium">Nombre</th>
                    <th className="px-4 py-3 font-medium">Proyecto</th>
                    <th className="px-4 py-3 font-medium">Prefijo</th>
                    <th className="px-4 py-3 font-medium">Permisos</th>
                    <th className="px-4 py-3 font-medium text-right">Límite/min</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 font-medium text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242424]">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-[#191919]">
                      <td className="px-4 py-3 font-medium text-[#F5F5F5] whitespace-nowrap">{k.name}</td>
                      <td className="px-4 py-3 text-[#A3A3A3] whitespace-nowrap">
                        {projectMap.get(k.project_id) ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#D4D4D4] whitespace-nowrap">
                        {k.key_prefix}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#A3A3A3]">
                        {k.permissions.join(', ')}
                      </td>
                      <td className="px-4 py-3 font-mono text-right text-[#A3A3A3] tabular-nums">
                        {k.rate_limit_per_min}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={k.status === 'active' ? 'text-[#4ADE80]' : 'text-[#737373]'}>
                          {k.status === 'active' ? 'Activa' : 'Revocada'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {k.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(k)}
                            className="inline-flex items-center gap-1 text-[#A3A3A3] hover:text-[#F87171] cursor-pointer"
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                            <span>Revocar</span>
                          </button>
                        ) : (
                          <span className="text-[#525252]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </div>

      {/* Modal crear API Key */}
      <Modal
        open={createKeyOpen}
        onClose={() => setCreateKeyOpen(false)}
        title="Crear API Key segura"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateKeyOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="admin-key-form">
              Generar
            </Button>
          </>
        }
      >
        <form id="admin-key-form" onSubmit={handleCreateKey} className="space-y-4">
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Nombre (ej. KimiBot Gateway)"
            required
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          />
          <select
            value={keyProjectId}
            onChange={(e) => setKeyProjectId(e.target.value)}
            required
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.environment})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={10000}
            value={keyRate}
            onChange={(e) => setKeyRate(Number(e.target.value))}
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          />
          <div className="space-y-1.5 text-xs">
            {['chat:write', 'models:read', 'usage:read', 'projects:admin'].map((perm) => (
              <label key={perm} className="flex items-center gap-2 text-[#D4D4D4]">
                <input
                  type="checkbox"
                  checked={keyPerms.includes(perm)}
                  onChange={() =>
                    setKeyPerms((prev) =>
                      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
                    )
                  }
                  className="accent-[#E53935]"
                />
                <span className="font-mono">{perm}</span>
              </label>
            ))}
          </div>
        </form>
      </Modal>

      {/* Revelación única */}
      <Modal
        open={Boolean(revealed)}
        onClose={() => setRevealed(null)}
        title="Copia tu API Key ahora"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setRevealed(null)}>
            Listo
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 p-3 rounded-lg bg-[#1F1711] border border-[#4A321F] text-xs text-[#FCD34D]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>No volverá a mostrarse. Solo su hash SHA-256 quedó guardado en PostgreSQL.</span>
          </div>
          <div className="flex items-center gap-2 p-3 rounded-lg bg-[#0D0D0D] border border-[#242424]">
            <code className="flex-1 font-mono text-xs text-[#F5F5F5] break-all">{revealed}</code>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                if (!revealed) return;
                await navigator.clipboard.writeText(revealed);
                setCopied(true);
              }}
              icon={copied ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
            >
              {copied ? 'Copiada' : 'Copiar'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal crear proyecto */}
      <Modal
        open={createProjOpen}
        onClose={() => setCreateProjOpen(false)}
        title="Nuevo proyecto"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateProjOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="admin-proj-form">
              Crear
            </Button>
          </>
        }
      >
        <form id="admin-proj-form" onSubmit={handleCreateProject} className="space-y-3">
          <input
            type="text"
            value={projName}
            onChange={(e) => setProjName(e.target.value)}
            placeholder="Nombre"
            required
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          />
          <input
            type="text"
            value={projSlug}
            onChange={(e) => setProjSlug(e.target.value)}
            placeholder="slug-del-proyecto"
            required
            className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          />
          <input
            type="text"
            value={projDesc}
            onChange={(e) => setProjDesc(e.target.value)}
            placeholder="Descripción breve (opcional)"
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          />
          <select
            value={projEnv}
            onChange={(e) => setProjEnv(e.target.value as AdminProject['environment'])}
            className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
          >
            <option value="Producción">Producción</option>
            <option value="Desarrollo">Desarrollo</option>
            <option value="Pruebas">Pruebas</option>
          </select>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) handleRevoke(revokeTarget);
        }}
        title="Revocar API Key"
        description={`Se revocará "${revokeTarget?.name ?? ''}" inmediatamente.`}
        confirmLabel="Revocar"
        destructive
      />
    </div>
  );
}
