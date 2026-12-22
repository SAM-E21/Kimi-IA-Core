import { useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import type { ToastVariant } from '../../types';

interface AccountPageProps {
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}

export function AccountPage({ onNotify }: AccountPageProps) {
  const { profile, role, accessToken, refreshProfile, resetPassword, signOut } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [responseStyle, setResponseStyle] = useState<'equilibrado' | 'tecnico' | 'conciso'>(
    profile?.response_style ?? 'equilibrado',
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { display_name: displayName.trim(), response_style: responseStyle },
        token: accessToken,
      });
      await refreshProfile();
      onNotify('Perfil actualizado', undefined, 'success');
    } catch (error) {
      onNotify(
        'Error al guardar',
        error instanceof Error ? error.message : 'Intenta nuevamente.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
            Mi cuenta
          </h1>
          <p className="mt-1.5 text-sm text-[#A3A3A3]">
            Administra tus datos personales y preferencias de conversación.
          </p>
        </div>

        <form
          onSubmit={handleSave}
          className="p-6 rounded-xl bg-[#151515] border border-[#242424] space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-name" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Nombre
              </label>
              <input
                id="acc-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#737373] mb-1.5">Correo</p>
              <p className="py-2 text-sm text-[#D4D4D4] truncate">{profile?.email ?? '—'}</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#D4D4D4] mb-2">Estilo de respuesta</p>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0D0D0D] border border-[#242424]">
              {(['equilibrado', 'tecnico', 'conciso'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setResponseStyle(s)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    responseStyle === s
                      ? 'bg-[#242424] text-[#F5F5F5]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#242424] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#737373]">
              <span>
                Rol verificado: <span className="font-mono text-[#D4D4D4]">{role ?? 'USER'}</span>
              </span>
              <button
                type="button"
                onClick={async () => {
                  await refreshProfile();
                  onNotify('Permisos verificados', undefined, 'info');
                }}
                className="text-[#A3A3A3] hover:text-[#F5F5F5] underline cursor-pointer"
              >
                Actualizar
              </button>
            </div>
            <Button variant="primary" size="sm" type="submit" disabled={saving}>
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </div>
        </form>

        <div className="p-6 rounded-xl bg-[#151515] border border-[#242424] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F5F5F5]">Seguridad de la cuenta</p>
            <p className="text-xs text-[#A3A3A3] mt-0.5">
              Envía un enlace para restablecer tu contraseña o cierra la sesión actual.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                if (!profile?.email) return;
                const res = await resetPassword(profile.email);
                if (res.error) onNotify('Error', res.error, 'error');
                else onNotify('Correo enviado', res.message, 'success');
              }}
            >
              Cambiar contraseña
            </Button>
            <Button variant="danger" size="sm" onClick={() => signOut()}>
              Cerrar sesión
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
