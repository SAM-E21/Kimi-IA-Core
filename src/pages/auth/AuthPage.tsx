import { ArrowLeft, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { KimiLogo } from '../../components/ui/KimiLogo';

interface AuthPageProps {
  onSuccess: () => void;
  onContinuePreview: () => void;
}

type AuthMode = 'login' | 'register' | 'recovery';

export function AuthPage({ onSuccess, onContinuePreview }: AuthPageProps) {
  const { supabaseConfigured, aiConfigured, signIn, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Introduce un correo electrónico válido.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await signIn(email, password);
        if (res.error) setError(res.error);
        else onSuccess();
      } else if (mode === 'register') {
        if (password.length < 8) {
          setError('La contraseña debe tener al menos 8 caracteres.');
          return;
        }
        const res = await signUp(email, password, displayName);
        if (res.error) setError(res.error);
        else if (res.message) setNotice(res.message);
      } else {
        const res = await resetPassword(email);
        if (res.error) setError(res.error);
        else if (res.message) setNotice(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#090909] text-[#F5F5F5] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <KimiLogo size={40} />
          <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-[#F5F5F5]">
            Kimi IA Core
          </h1>
          <p className="mt-1.5 text-sm text-[#A3A3A3]">
            {mode === 'login' && 'Inicia sesión para acceder a tus conversaciones y agentes.'}
            {mode === 'register' && 'Crea tu cuenta en Kimi IA. Los nuevos usuarios reciben rol USER.'}
            {mode === 'recovery' && 'Recupera el acceso a tu cuenta mediante correo electrónico.'}
          </p>
        </div>

        {!supabaseConfigured && (
          <div className="p-4 rounded-xl bg-[#151515] border border-[#2A2A2A] text-xs text-[#A3A3A3] space-y-2 leading-relaxed">
            <div className="flex items-start gap-2.5 text-[#FBBF24]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="font-medium">Supabase Auth pendiente de configuración</p>
            </div>
            <p>
              Para activar registro real, inicio de sesión y persistencia PostgreSQL, configura{' '}
              <span className="font-mono text-[#F5F5F5]">SUPABASE_URL</span>,{' '}
              <span className="font-mono text-[#F5F5F5]">SUPABASE_ANON_KEY</span> y{' '}
              <span className="font-mono text-[#F5F5F5]">SUPABASE_SERVICE_ROLE_KEY</span> en tus
              variables de entorno y ejecuta las migraciones SQL en <span className="font-mono">supabase/</span>.
            </p>
            {aiConfigured && (
              <p className="text-[#4ADE80]">
                El proveedor de IA del servidor está disponible para probar el chat público.
              </p>
            )}
          </div>
        )}

        <div className="p-6 rounded-xl bg-[#151515] border border-[#242424] space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D0D0D] border border-[#242424]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setNotice(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-[#242424] text-[#F5F5F5]' : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
                setNotice(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#242424] text-[#F5F5F5]'
                  : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                  Nombre
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Tu nombre"
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#E53935] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#D4D4D4] mb-1.5">
                Correo electrónico
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                required
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#E53935] focus:outline-none"
              />
            </div>

            {mode !== 'recovery' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-pass" className="block text-xs font-medium text-[#D4D4D4]">
                    Contraseña
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('recovery');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-[11px] text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  )}
                </div>
                <input
                  id="auth-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  required
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5] placeholder-[#737373] focus:border-[#E53935] focus:outline-none"
                />
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 text-xs text-[#FCA5A5] bg-[#1E1212] border border-[#4B2121] rounded-lg p-3" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 text-xs text-[#BBF7D0] bg-[#101E15] border border-[#1E472A] rounded-lg p-3">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#4ADE80]" />
                <span>{notice}</span>
              </div>
            )}

            <Button
              variant="primary"
              type="submit"
              disabled={submitting || !supabaseConfigured}
              className="w-full"
            >
              {submitting
                ? 'Procesando...'
                : mode === 'login'
                  ? 'Entrar'
                  : mode === 'register'
                    ? 'Registrarme'
                    : 'Enviar enlace'}
            </Button>
          </form>

          {mode === 'recovery' && (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setNotice(null);
              }}
              className="w-full text-center text-xs text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
            >
              Volver a iniciar sesión
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onContinuePreview}
          className="w-full inline-flex items-center justify-center gap-2 text-xs text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Volver al chat público</span>
        </button>
      </div>
    </div>
  );
}
