import { KeyRound, PauseCircle, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import type { ToastVariant } from '../../types';

interface ApiAccessGrant {
  userId: string;
  enabled: boolean;
  isSuspended: boolean;
  maxKeys: number;
  maxProjects: number;
  maxRateLimitPerMin: number;
  dailyRequestLimit: number;
  monthlyTokenLimit: number;
  monthlyBudgetUsd: number;
  allowedScopes: Array<'chat:write' | 'models:read' | 'usage:read'>;
  allowedModels: string[];
  notes: string;
}

interface AdminApiUserRow {
  id: string;
  email: string;
  display_name: string;
  role: 'USER' | 'API_USER' | 'ADMIN';
  is_active: boolean;
  created_at: string;
  grant: ApiAccessGrant;
  usage: {
    todayRequests: number;
    monthRequests: number;
    monthTokens: number;
    monthCostUsd: number;
    activeKeysCount: number;
    projectsCount: number;
  };
}

interface AvailableModel {
  id: string;
  api_id: string;
  name: string;
}

const ALL_SCOPES: Array<{ value: 'chat:write' | 'models:read' | 'usage:read'; label: string }> = [
  { value: 'chat:write', label: 'chat:write (inferencia)' },
  { value: 'models:read', label: 'models:read (listar modelos)' },
  { value: 'usage:read', label: 'usage:read (ver consumo)' },
];

function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return `$${amount.toFixed(5)}`;
  return `$${amount.toFixed(2)}`;
}

export function AdminApiUsersPage({
  onNotify,
}: {
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}) {
  const { accessToken } = useAuth();
  const [rows, setRows] = useState<AdminApiUserRow[]>([]);
  const [models, setModels] = useState<AvailableModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<AdminApiUserRow | null>(null);
  const [draft, setDraft] = useState<ApiAccessGrant | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const res = await apiRequest<{
        apiUsers: AdminApiUserRow[];
        availableModels: AvailableModel[];
      }>('/api/admin/api-users', { token: accessToken });
      setRows(res.apiUsers ?? []);
      setModels(res.availableModels ?? []);
    } catch (err) {
      onNotify('Error al cargar usuarios API', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openEditor = (row: AdminApiUserRow) => {
    setEditing(row);
    setDraft({
      ...row.grant,
      allowedScopes: row.grant.allowedScopes?.length
        ? [...row.grant.allowedScopes]
        : ['chat:write', 'models:read', 'usage:read'],
      allowedModels: [...(row.grant.allowedModels ?? [])],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !editing || !draft) return;
    setSaving(true);
    try {
      await apiRequest(`/api/admin/users/${editing.id}/api-access`, {
        method: 'PUT',
        token: accessToken,
        body: {
          enabled: draft.enabled,
          isSuspended: draft.isSuspended,
          maxKeys: Number(draft.maxKeys) || 1,
          maxProjects: Number(draft.maxProjects) || 1,
          maxRateLimitPerMin: Number(draft.maxRateLimitPerMin) || 1,
          dailyRequestLimit: Math.max(0, Number(draft.dailyRequestLimit) || 0),
          monthlyTokenLimit: Math.max(0, Number(draft.monthlyTokenLimit) || 0),
          monthlyBudgetUsd: Math.max(0, Number(draft.monthlyBudgetUsd) || 0),
          allowedScopes: draft.allowedScopes,
          allowedModels: draft.allowedModels,
          notes: draft.notes,
        },
      });
      setEditing(null);
      setDraft(null);
      await load();
      onNotify(
        'Permisos API actualizados',
        draft.enabled
          ? `${editing.email} tiene acceso al Portal API con los límites guardados.`
          : `Se revocó el acceso API a ${editing.email}.`,
        'success',
      );
    } catch (err) {
      onNotify('Error al guardar límites', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSaving(false);
    }
  };

  const apiUsersCount = rows.filter((r) => r.role === 'API_USER').length;
  const suspendedCount = rows.filter((r) => r.role === 'API_USER' && r.grant.isSuspended).length;
  const totalMonthCost = rows
    .filter((r) => r.role === 'API_USER')
    .reduce((acc, r) => acc + Number(r.usage.monthCostUsd || 0), 0);

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Acceso API y límites
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Otorga permiso <span className="font-mono text-[#F5F5F5]">API_USER</span>, define cuotas
              por usuario, modelos permitidos y supervisa sus gastos estimados.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void load()}
            disabled={loading}
          >
            Actualizar
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl bg-[#151515] border border-[#242424] p-4">
            <p className="text-xs text-[#A3A3A3]">Usuarios con Portal API</p>
            <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
              {apiUsersCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#151515] border border-[#242424] p-4">
            <p className="text-xs text-[#A3A3A3]">Pausados temporalmente</p>
            <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
              {suspendedCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#151515] border border-[#242424] p-4">
            <p className="text-xs text-[#A3A3A3]">Gasto mensual API_USER</p>
            <p className="mt-2 font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
              {formatUsd(totalMonthCost)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#151515]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#242424] text-[#737373]">
                <th className="px-4 py-3 font-medium">Usuario</th>
                <th className="px-4 py-3 font-medium">Rol</th>
                <th className="px-4 py-3 font-medium">Estado API</th>
                <th className="px-4 py-3 font-medium text-right">Keys</th>
                <th className="px-4 py-3 font-medium text-right">Tokens mes</th>
                <th className="px-4 py-3 font-medium text-right">Gasto mes</th>
                <th className="px-4 py-3 font-medium text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242424]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#737373]">
                    Cargando usuarios...
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#191919]">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#F5F5F5]">{row.display_name}</p>
                      <p className="text-[11px] text-[#737373]">{row.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <span
                        className={
                          row.role === 'ADMIN'
                            ? 'text-[#E53935]'
                            : row.role === 'API_USER'
                              ? 'text-[#4ADE80]'
                              : 'text-[#A3A3A3]'
                        }
                      >
                        {row.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {row.role === 'ADMIN' ? (
                        <span className="inline-flex items-center gap-1 text-[#A3A3A3]">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#E53935]" />
                          Ilimitado
                        </span>
                      ) : row.role === 'API_USER' ? (
                        row.grant.isSuspended ? (
                          <span className="inline-flex items-center gap-1 text-[#F87171]">
                            <PauseCircle className="w-3.5 h-3.5" />
                            Pausado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#4ADE80]">
                            <KeyRound className="w-3.5 h-3.5" />
                            Habilitado ({row.grant.dailyRequestLimit || '∞'}/día)
                          </span>
                        )
                      ) : (
                        <span className="text-[#737373]">Sin acceso</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#A3A3A3]">
                      {row.usage.activeKeysCount}
                      {row.role === 'API_USER' ? ` / ${row.grant.maxKeys}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#A3A3A3]">
                      {row.usage.monthTokens.toLocaleString('es-ES')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F5F5F5]">
                      {formatUsd(row.usage.monthCostUsd)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {row.role === 'ADMIN' ? (
                        <span className="text-[#737373]">Admin</span>
                      ) : (
                        <Button
                          variant={row.role === 'API_USER' ? 'secondary' : 'primary'}
                          size="sm"
                          icon={<SlidersHorizontal className="w-3 h-3" />}
                          onClick={() => openEditor(row)}
                        >
                          {row.role === 'API_USER' ? 'Editar límites' : 'Dar acceso API'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal configuración de permisos y límites */}
      <Modal
        open={Boolean(editing && draft)}
        onClose={() => {
          setEditing(null);
          setDraft(null);
        }}
        title={editing ? `Permisos API · ${editing.email}` : 'Permisos API'}
        description="Define si el usuario puede entrar al Portal API y los límites estrictos aplicados en el servidor."
        size="lg"
      >
        {draft && (
          <form onSubmit={handleSave} className="space-y-5">
            <div className="flex flex-wrap gap-6 p-3.5 rounded-lg bg-[#0D0D0D] border border-[#242424]">
              <label className="flex items-center gap-2 text-xs text-[#F5F5F5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                  className="accent-[#E53935]"
                />
                Habilitar acceso al menú de APIs (API_USER)
              </label>

              <label className="flex items-center gap-2 text-xs text-[#FCA5A5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isSuspended}
                  onChange={(e) => setDraft({ ...draft, isSuspended: e.target.checked })}
                  className="accent-[#E53935]"
                />
                Pausar todas sus API Keys ahora
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">Máx. API Keys activas</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={draft.maxKeys}
                  onChange={(e) => setDraft({ ...draft, maxKeys: Number(e.target.value) || 1 })}
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">Máx. proyectos</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={draft.maxProjects}
                  onChange={(e) => setDraft({ ...draft, maxProjects: Number(e.target.value) || 1 })}
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">Rate limit máx. (/min)</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={draft.maxRateLimitPerMin}
                  onChange={(e) =>
                    setDraft({ ...draft, maxRateLimitPerMin: Number(e.target.value) || 1 })
                  }
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">
                  Límite peticiones/día (0 = ∞)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.dailyRequestLimit}
                  onChange={(e) =>
                    setDraft({ ...draft, dailyRequestLimit: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">
                  Cuota tokens/mes (0 = ∞)
                </label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={draft.monthlyTokenLimit}
                  onChange={(e) =>
                    setDraft({ ...draft, monthlyTokenLimit: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A3A3A3] mb-1">
                  Presupuesto USD/mes (0 = ∞)
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={draft.monthlyBudgetUsd}
                  onChange={(e) =>
                    setDraft({ ...draft, monthlyBudgetUsd: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs font-mono text-[#F5F5F5]"
                />
              </div>
            </div>

            <div>
              <p className="text-[11px] text-[#A3A3A3] mb-2">Scopes permitidos</p>
              <div className="flex flex-wrap gap-4">
                {ALL_SCOPES.map((s) => (
                  <label key={s.value} className="flex items-center gap-2 text-xs text-[#F5F5F5]">
                    <input
                      type="checkbox"
                      checked={draft.allowedScopes.includes(s.value)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...draft.allowedScopes, s.value]
                          : draft.allowedScopes.filter((item) => item !== s.value);
                        setDraft({ ...draft, allowedScopes: next });
                      }}
                      className="accent-[#E53935]"
                    />
                    <span className="font-mono">{s.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] text-[#A3A3A3] mb-2">
                Modelos permitidos (sin selección = todos los públicos habilitados)
              </p>
              <div className="flex flex-wrap gap-3">
                {models.map((m) => {
                  const checked = draft.allowedModels.includes(m.id);
                  return (
                    <label key={m.id} className="flex items-center gap-2 text-xs text-[#F5F5F5]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draft.allowedModels, m.id]
                            : draft.allowedModels.filter((id) => id !== m.id);
                          setDraft({ ...draft, allowedModels: next });
                        }}
                        className="accent-[#E53935]"
                      />
                      <span>{m.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#A3A3A3] mb-1">
                Nota interna / mensaje para el usuario (opcional)
              </label>
              <input
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Ej. Acceso aprobado para pruebas de integración."
                className="w-full rounded-lg bg-[#0D0D0D] border border-[#242424] px-3 py-2 text-xs text-[#F5F5F5]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setDraft(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={saving || draft.allowedScopes.length === 0}
              >
                {saving ? 'Guardando...' : 'Guardar permisos'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
