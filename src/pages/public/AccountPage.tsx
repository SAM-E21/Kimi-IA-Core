import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import type { ToastVariant } from '../../types';

interface AccountPageProps {
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}

interface ModelOption {
  id: string;
  name: string;
}

const ACCENT_COLORS = ['#E53935', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#525252'];

export function AccountPage({ onNotify }: AccountPageProps) {
  const { profile, preferences, role, accessToken, refreshProfile, resetPassword, signOut } =
    useAuth();

  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [preferredModelId, setPreferredModelId] = useState(profile?.preferred_model_id ?? '');
  const [responseStyle, setResponseStyle] = useState<'equilibrado' | 'tecnico' | 'conciso'>(
    profile?.response_style ?? 'equilibrado',
  );
  const [avatarText, setAvatarText] = useState(preferences?.avatarText ?? '');
  const [accentColor, setAccentColor] = useState(preferences?.accentColor ?? '#E53935');
  const [aboutUser, setAboutUser] = useState(preferences?.aboutUser ?? '');
  const [customInstructions, setCustomInstructions] = useState(
    preferences?.customInstructions ?? '',
  );
  const [tone, setTone] = useState<'natural' | 'profesional' | 'cercano' | 'didactico'>(
    preferences?.tone ?? 'natural',
  );
  const [responseLength, setResponseLength] = useState<'breve' | 'media' | 'detallada'>(
    preferences?.responseLength ?? 'media',
  );
  const [language, setLanguage] = useState<'auto' | 'es' | 'en' | 'pt'>(
    preferences?.language ?? 'auto',
  );
  const [useCustomPreferences, setUseCustomPreferences] = useState(
    preferences?.useCustomPreferences ?? true,
  );
  const [models, setModels] = useState<ModelOption[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(profile?.display_name ?? '');
    setPreferredModelId(profile?.preferred_model_id ?? '');
    setResponseStyle(profile?.response_style ?? 'equilibrado');
  }, [profile]);

  useEffect(() => {
    if (!preferences) return;
    setAvatarText(preferences.avatarText ?? '');
    setAccentColor(preferences.accentColor ?? '#E53935');
    setAboutUser(preferences.aboutUser ?? '');
    setCustomInstructions(preferences.customInstructions ?? '');
    setTone(preferences.tone ?? 'natural');
    setResponseLength(preferences.responseLength ?? 'media');
    setLanguage(preferences.language ?? 'auto');
    setUseCustomPreferences(preferences.useCustomPreferences ?? true);
  }, [preferences]);

  useEffect(() => {
    apiRequest<{ models: ModelOption[] }>('/api/models')
      .then((res) => setModels(res.models ?? []))
      .catch(() => undefined);
  }, []);

  const avatarPreview = (avatarText.trim() || displayName.trim().slice(0, 2) || 'K').toUpperCase();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: {
          display_name: displayName.trim(),
          preferred_model_id: preferredModelId || null,
          response_style: responseStyle,
          avatarText: avatarText.trim(),
          accentColor,
          aboutUser: aboutUser.trim(),
          customInstructions: customInstructions.trim(),
          tone,
          responseLength,
          language,
          useCustomPreferences,
        },
        token: accessToken,
      });
      await refreshProfile();
      onNotify('Cuenta y preferencias guardadas', undefined, 'success');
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
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-7 bg-[#090909]">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
            Mi cuenta y preferencias de IA
          </h1>
          <p className="mt-1.5 text-sm text-[#A3A3A3]">
            Personaliza tu perfil y define cómo quieres que Kimi IA te responda en tus chats.
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          {/* Identidad visual */}
          <div className="p-6 rounded-xl bg-[#121212] border border-[#242424] space-y-5">
            <div className="flex items-center gap-4">
              <div
                className="w-14 h-14 rounded-xl flex items-center justify-center font-display text-lg font-semibold text-[#F5F5F5] shrink-0"
                style={{ backgroundColor: accentColor }}
              >
                {avatarPreview}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                  {displayName || profile?.email}
                </p>
                <p className="text-xs text-[#737373] truncate">
                  {profile?.email ?? '—'} · Rol {role ?? 'USER'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="acc-name" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Nombre visible
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="acc-avatar" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Iniciales o insignia (opcional)
                </label>
                <input
                  id="acc-avatar"
                  type="text"
                  maxLength={4}
                  value={avatarText}
                  onChange={(e) => setAvatarText(e.target.value)}
                  placeholder="Ej. KJ"
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div>
                <p className="text-xs font-medium text-[#D4D4D4] mb-2">Color de perfil</p>
                <div className="flex items-center gap-2">
                  {ACCENT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setAccentColor(hex)}
                      aria-label={`Color ${hex}`}
                      className={`w-7 h-7 rounded-full cursor-pointer border-2 transition-transform ${
                        accentColor === hex ? 'border-[#F5F5F5] scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="acc-model" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Modelo preferido por defecto
                </label>
                <select
                  id="acc-model"
                  value={preferredModelId}
                  onChange={(e) => setPreferredModelId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                >
                  <option value="">Usar modelo predeterminado del sistema</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Preferencias de respuesta de IA */}
          <div className="p-6 rounded-xl bg-[#121212] border border-[#242424] space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#F5F5F5]">
                  Preferencias para responder
                </h2>
                <p className="text-xs text-[#A3A3A3] mt-0.5">
                  Se aplican automáticamente a tus conversaciones privadas con Kimi IA.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#D4D4D4] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={useCustomPreferences}
                  onChange={(e) => setUseCustomPreferences(e.target.checked)}
                  className="accent-[#E53935]"
                />
                <span>Activas</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#D4D4D4] mb-1.5">Estilo</label>
                <select
                  value={responseStyle}
                  onChange={(e) =>
                    setResponseStyle(e.target.value as 'equilibrado' | 'tecnico' | 'conciso')
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                >
                  <option value="equilibrado">Equilibrado</option>
                  <option value="tecnico">Técnico</option>
                  <option value="conciso">Conciso</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D4D4D4] mb-1.5">Tono</label>
                <select
                  value={tone}
                  onChange={(e) =>
                    setTone(e.target.value as 'natural' | 'profesional' | 'cercano' | 'didactico')
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                >
                  <option value="natural">Natural</option>
                  <option value="profesional">Profesional</option>
                  <option value="cercano">Cercano</option>
                  <option value="didactico">Didáctico</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D4D4D4] mb-1.5">Longitud</label>
                <select
                  value={responseLength}
                  onChange={(e) =>
                    setResponseLength(e.target.value as 'breve' | 'media' | 'detallada')
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                >
                  <option value="breve">Breve</option>
                  <option value="media">Media</option>
                  <option value="detallada">Detallada</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D4D4D4] mb-1.5">Idioma</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'auto' | 'es' | 'en' | 'pt')}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] focus:border-[#E53935] focus:outline-none"
                >
                  <option value="auto">Automático</option>
                  <option value="es">Español</option>
                  <option value="en">Inglés</option>
                  <option value="pt">Portugués</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="acc-about" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Sobre ti (¿a qué te dedicas, qué nivel o intereses tienes?)
              </label>
              <textarea
                id="acc-about"
                rows={3}
                maxLength={1200}
                value={aboutUser}
                onChange={(e) => setAboutUser(e.target.value)}
                placeholder="Ej. Desarrollo aplicaciones web en TypeScript y Python; me interesa ir directo al código y a buenas prácticas."
                className="w-full resize-y px-3.5 py-2.5 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#E53935] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="acc-instructions"
                className="block text-xs font-medium text-[#D4D4D4] mb-1.5"
              >
                Instrucciones personalizadas para Kimi IA
              </label>
              <textarea
                id="acc-instructions"
                rows={4}
                maxLength={2400}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Ej. Evita introducciones largas, usa listas claras, explica errores con causa y solución exacta."
                className="w-full resize-y px-3.5 py-2.5 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#E53935] focus:outline-none"
              />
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
                {saving ? 'Guardando...' : 'Guardar preferencias'}
              </Button>
            </div>
          </div>
        </form>

        {/* Seguridad */}
        <div className="p-6 rounded-xl bg-[#121212] border border-[#242424] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
