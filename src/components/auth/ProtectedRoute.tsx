import { Lock } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../ui/Button';

interface AdminGuardProps {
  onGoPublic: () => void;
  onGoAuth: () => void;
  children: ReactNode;
}

/**
 * Protección visual de ruta para el panel administrativo.
 * La autorización REAL se exige siempre en `/api/admin/*` y mediante RLS en Supabase.
 */
export function AdminGuard({ onGoPublic, onGoAuth, children }: AdminGuardProps) {
  const { loading, session, isAdmin, supabaseConfigured, refreshProfile } = useAuth();
  const [checking, setChecking] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#090909] text-[#A3A3A3] flex items-center justify-center text-sm">
        Verificando permisos...
      </div>
    );
  }

  if (!supabaseConfigured || !session) {
    return (
      <div className="min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full p-6 rounded-xl bg-[#151515] border border-[#242424] text-center space-y-4">
          <div className="w-10 h-10 rounded-lg bg-[#1E1212] border border-[#4B2121] text-[#E53935] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-display text-lg font-semibold">Acceso restringido</h1>
          <p className="text-sm text-[#A3A3A3] leading-relaxed">
            {supabaseConfigured
              ? 'Debes iniciar sesión con una cuenta que tenga rol ADMIN verificado en Supabase.'
              : 'El panel administrativo requiere Supabase Auth y PostgreSQL configurados en el servidor.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={onGoPublic}>
              Volver al chat
            </Button>
            <Button variant="primary" size="sm" onClick={onGoAuth}>
              Iniciar sesión
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full p-6 rounded-xl bg-[#151515] border border-[#242424] text-center space-y-4">
          <div className="w-10 h-10 rounded-lg bg-[#1E1212] border border-[#4B2121] text-[#E53935] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-display text-lg font-semibold">Sin permisos administrativos</h1>
          <p className="text-sm text-[#A3A3A3] leading-relaxed">
            Tu cuenta tiene rol <span className="font-mono text-[#F5F5F5]">USER</span>. El acceso a
            la consola de infraestructura está reservado exclusivamente para administradores.
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                await refreshProfile();
                setChecking(false);
              }}
            >
              {checking ? 'Verificando...' : 'Volver a comprobar'}
            </Button>
            <Button variant="primary" size="sm" onClick={onGoPublic}>
              Ir a Kimi IA Chat
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
