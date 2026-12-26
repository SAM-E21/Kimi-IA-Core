import { Bot, Info, KeyRound, LogOut, MessageSquare, Shield, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { KimiLogo } from '../components/ui/KimiLogo';

export type PublicRoute = 'chat' | 'agents' | 'info' | 'api' | 'account';

interface PublicLayoutProps {
  activeRoute: PublicRoute;
  onNavigate: (route: PublicRoute) => void;
  onOpenAuth: () => void;
  onOpenAdmin: () => void;
  children: ReactNode;
}

/**
 * Experiencia PÚBLICA limpia y enfocada exclusivamente en Chat y Agentes.
 * No muestra paneles administrativos, estadísticas globales ni infraestructura interna.
 */
export function PublicLayout({
  activeRoute,
  onNavigate,
  onOpenAuth,
  onOpenAdmin,
  children,
}: PublicLayoutProps) {
  const { session, profile, isAdmin, hasApiAccess, signOut } = useAuth();

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-[#090909] text-[#F5F5F5]">
      <header className="h-14 px-4 sm:px-6 border-b border-[#242424] bg-[#090909] flex items-center justify-between gap-6 shrink-0">
        {/* Zona 1: Marca */}
        <button
          type="button"
          onClick={() => onNavigate('chat')}
          className="flex items-center gap-2.5 shrink-0 cursor-pointer"
        >
          <KimiLogo size={26} />
          <span className="font-display text-[15px] font-semibold tracking-tight text-[#F5F5F5] whitespace-nowrap">
            Kimi IA
          </span>
        </button>

        {/* Zona 2: Navegación simple */}
        <nav aria-label="Navegación principal" className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoute === 'chat'
                ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('agents')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoute === 'agents'
                ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
            }`}
          >
            <Bot className="w-4 h-4" />
            <span>Agentes</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('info')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoute === 'info'
                ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
            }`}
          >
            <Info className="w-4 h-4" />
            <span>Info</span>
          </button>

          {session && hasApiAccess && (
            <button
              type="button"
              onClick={() => onNavigate('api')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeRoute === 'api'
                  ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                  : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              <KeyRound className="w-4 h-4 text-[#E53935]" />
              <span>APIs</span>
            </button>
          )}

          {session && (
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeRoute === 'account'
                  ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                  : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Cuenta</span>
            </button>
          )}
        </nav>

        {/* Zona 3: Acción principal */}
        <div className="flex items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1313] border border-[#E53935]/40 text-xs font-medium text-[#F5F5F5] hover:bg-[#241616] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 text-[#E53935]" />
              <span>Admin</span>
            </button>
          )}

          {session ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('account')}
                className="hidden md:inline text-xs text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors truncate max-w-[140px] cursor-pointer"
              >
                {profile?.display_name || profile?.email}
              </button>
              <button
                type="button"
                onClick={() => signOut()}
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                className="p-2 rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#151515] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3.5 py-1.5 rounded-lg bg-[#E53935] hover:bg-[#C62828] text-xs font-medium text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Iniciar sesión
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden">{children}</main>
    </div>
  );
}
