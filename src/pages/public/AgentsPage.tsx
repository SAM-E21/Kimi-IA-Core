import { Bot, Copy, Edit3, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import type { ToastVariant } from '../../types';
import type { AgentItem, PublicModelItem } from './PublicChatPage';

interface AgentsPageProps {
  agents: AgentItem[];
  onAgentsChange: (agents: AgentItem[]) => void;
  onStartChatWithAgent: (agentId: string) => void;
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}

const AVATAR_OPTIONS = ['K', 'A', 'M', 'C', 'R', 'S', 'D', 'T'];
const STYLE_OPTIONS: AgentItem['communication_style'][] = [
  'Equilibrado',
  'Técnico',
  'Conciso',
  'Didáctico',
  'Creativo',
];

export function AgentsPage({
  agents,
  onAgentsChange,
  onStartChatWithAgent,
  onNotify,
}: AgentsPageProps) {
  const { session, accessToken } = useAuth();
  const isAuthenticated = Boolean(session && accessToken);

  const [models, setModels] = useState<PublicModelItem[]>([]);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AgentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgentItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [avatar, setAvatar] = useState('K');
  const [personality, setPersonality] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [goal, setGoal] = useState('');
  const [communicationStyle, setCommunicationStyle] =
    useState<AgentItem['communication_style']>('Equilibrado');
  const [defaultModelId, setDefaultModelId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ models: PublicModelItem[] }>('/api/models')
      .then((res) => setModels(res.models))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.goal.toLowerCase().includes(q),
    );
  }, [agents, search]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setAvatar('K');
    setPersonality('');
    setCustomInstructions('');
    setGoal('');
    setCommunicationStyle('Equilibrado');
    setDefaultModelId('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (agent: AgentItem) => {
    setEditing(agent);
    setName(agent.name);
    setDescription(agent.description);
    setAvatar(agent.avatar || 'K');
    setPersonality(agent.personality);
    setCustomInstructions(agent.custom_instructions);
    setGoal(agent.goal);
    setCommunicationStyle(agent.communication_style);
    setDefaultModelId(agent.default_model_id ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('El nombre del agente es obligatorio.');
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim(),
      avatar,
      personality: personality.trim(),
      custom_instructions: customInstructions.trim(),
      goal: goal.trim(),
      communication_style: communicationStyle,
      default_model_id: defaultModelId || null,
    };

    setSaving(true);
    setFormError(null);
    try {
      if (isAuthenticated && accessToken) {
        if (editing) {
          const res = await apiRequest<{ agent: AgentItem }>(`/api/agents/${editing.id}`, {
            method: 'PATCH',
            body: payload,
            token: accessToken,
          });
          onAgentsChange(agents.map((a) => (a.id === editing.id ? res.agent : a)));
          onNotify('Agente actualizado', res.agent.name, 'success');
        } else {
          const res = await apiRequest<{ agent: AgentItem }>('/api/agents', {
            method: 'POST',
            body: payload,
            token: accessToken,
          });
          onAgentsChange([res.agent, ...agents]);
          onNotify('Agente creado', res.agent.name, 'success');
        }
      } else {
        const now = new Date().toISOString();
        if (editing) {
          onAgentsChange(
            agents.map((a) =>
              a.id === editing.id ? { ...a, ...payload, updated_at: now } : a,
            ),
          );
          onNotify('Agente actualizado (local)', payload.name, 'success');
        } else {
          const localAgent: AgentItem = {
            id: `local-agent-${Date.now()}`,
            ...payload,
            created_at: now,
            updated_at: now,
          };
          onAgentsChange([localAgent, ...agents]);
          onNotify('Agente creado (local)', localAgent.name, 'success');
        }
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'No se pudo guardar el agente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (agent: AgentItem) => {
    try {
      if (isAuthenticated && accessToken) {
        const res = await apiRequest<{ agent: AgentItem }>(`/api/agents/${agent.id}/duplicate`, {
          method: 'POST',
          token: accessToken,
        });
        onAgentsChange([res.agent, ...agents]);
        onNotify('Agente duplicado', res.agent.name, 'success');
      } else {
        const copy: AgentItem = {
          ...agent,
          id: `local-agent-${Date.now()}`,
          name: `${agent.name} (Copia)`.slice(0, 80),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        onAgentsChange([copy, ...agents]);
        onNotify('Agente duplicado (local)', copy.name, 'success');
      }
    } catch {
      onNotify('Error al duplicar', undefined, 'error');
    }
  };

  const handleDelete = async (agent: AgentItem) => {
    try {
      if (isAuthenticated && accessToken) {
        await apiRequest(`/api/agents/${agent.id}`, { method: 'DELETE', token: accessToken });
      }
      onAgentsChange(agents.filter((a) => a.id !== agent.id));
      onNotify('Agente eliminado', agent.name, 'info');
    } catch {
      onNotify('Error al eliminar', undefined, 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Mis agentes
            </h1>
            <p className="mt-1.5 text-sm text-[#A3A3A3] max-w-xl leading-relaxed">
              Crea asistentes personalizados con instrucciones, objetivo y estilo propios para cada
              conversación.
            </p>
          </div>
          <Button
            variant="primary"
            icon={<Plus className="w-4 h-4" />}
            onClick={openCreate}
          >
            Nuevo agente
          </Button>
        </div>

        {!isAuthenticated && (
          <div className="p-3.5 rounded-lg bg-[#151515] border border-[#242424] text-xs text-[#A3A3A3] leading-relaxed">
            Sin sesión activa: los agentes que crees aquí se guardan únicamente en tu navegador.
            Cuando conectes Supabase Auth se sincronizarán de forma privada con tu cuenta.
          </div>
        )}

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar agentes..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-[#151515] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#3A3A3A] focus:outline-none"
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Bot className="w-5 h-5" />}
            title="Aún no tienes agentes personalizados"
            description="Crea un agente con personalidad e instrucciones específicas para iniciar conversaciones independientes."
            actionLabel="Crear mi primer agente"
            onAction={openCreate}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((agent) => (
              <article
                key={agent.id}
                className="p-5 rounded-xl bg-[#151515] border border-[#242424] hover:border-[#333333] transition-colors flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-[#1A1313] border border-[#E53935]/35 flex items-center justify-center font-display text-sm font-semibold text-[#F5F5F5] shrink-0">
                      {agent.avatar || agent.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-base font-semibold text-[#F5F5F5] truncate">
                        {agent.name}
                      </h2>
                      <p className="text-xs text-[#737373] mt-0.5">
                        Estilo {agent.communication_style}
                        {agent.goal ? ` · ${agent.goal.slice(0, 38)}` : ''}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-[#A3A3A3] leading-relaxed line-clamp-2">
                    {agent.description || agent.personality || 'Sin descripción.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#242424] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(agent)}
                      title="Editar"
                      className="p-1.5 rounded-md text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#242424] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(agent)}
                      title="Duplicar"
                      className="p-1.5 rounded-md text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#242424] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(agent)}
                      title="Eliminar"
                      className="p-1.5 rounded-md text-[#A3A3A3] hover:text-[#F87171] hover:bg-[#241313] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<MessageSquare className="w-3.5 h-3.5" />}
                    onClick={() => onStartChatWithAgent(agent.id)}
                  >
                    Conversar
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar agente' : 'Crear agente personalizado'}
        description="Las instrucciones se aplican bajo las políticas de seguridad de Kimi IA Core."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" form="agent-form" disabled={saving}>
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Crear agente'}
            </Button>
          </>
        }
      >
        <form id="agent-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4">
            <div>
              <label htmlFor="ag-name" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Nombre
              </label>
              <input
                id="ag-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Tutor de Matemáticas"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#D4D4D4] mb-1.5">Avatar</p>
              <div className="flex items-center gap-1">
                {AVATAR_OPTIONS.slice(0, 5).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setAvatar(ch)}
                    className={`w-9 h-9 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      avatar === ch
                        ? 'bg-[#E53935] border-[#E53935] text-[#F5F5F5]'
                        : 'bg-[#0D0D0D] border-[#242424] text-[#A3A3A3] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="ag-desc" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
              Descripción breve
            </label>
            <input
              id="ag-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="¿En qué se especializa este agente?"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ag-style" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Estilo de comunicación
              </label>
              <select
                id="ag-style"
                value={communicationStyle}
                onChange={(e) =>
                  setCommunicationStyle(e.target.value as AgentItem['communication_style'])
                }
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none cursor-pointer"
              >
                {STYLE_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ag-model" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Modelo asignado
              </label>
              <select
                id="ag-model"
                value={defaultModelId}
                onChange={(e) => setDefaultModelId(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none cursor-pointer"
              >
                <option value="">Modelo predeterminado</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ag-goal" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
              Objetivo
            </label>
            <input
              id="ag-goal"
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Ej. Guiar al estudiante paso a paso sin dar solo la respuesta final"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ag-personality"
              className="block text-xs font-medium text-[#D4D4D4] mb-1.5"
            >
              Personalidad
            </label>
            <input
              id="ag-personality"
              type="text"
              value={personality}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder="Ej. Paciente, claro, estructurado y riguroso"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="ag-inst" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
              Instrucciones personalizadas
            </label>
            <textarea
              id="ag-inst"
              rows={4}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Define reglas, formato de respuesta o ejemplos que debe seguir este agente..."
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none resize-none"
            />
          </div>

          {formError && (
            <p className="text-xs text-[#F87171]" role="alert">
              {formError}
            </p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
        }}
        title="Eliminar agente"
        description={`¿Deseas eliminar "${deleteTarget?.name ?? ''}"?`}
        confirmLabel="Eliminar"
        destructive
      />
    </div>
  );
}
