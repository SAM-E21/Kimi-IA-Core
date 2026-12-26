import {
  Activity,
  ArrowLeft,
  BarChart3,
  Boxes,
  Brain,
  Code2,
  Cpu,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  KeyRound,
  LayoutDashboard,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Server,
  Settings,
  Shield,
  SlidersHorizontal,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { KimiLogo } from '../components/ui/KimiLogo';

export type AdminSection =
  | 'admin-chat'
  | 'admin-memory'
  | 'dashboard'
  | 'activity'
  | 'statistics'
  | 'models'
  | 'providers'
  | 'inference-settings'
  | 'model-routing'
  | 'api-overview'
  | 'api-keys'
  | 'projects'
  | 'endpoints'
  | 'usage'
  | 'logs'
  | 'users'
  | 'roles'
  | 'api-users'
  | 'accounts'
  | 'configuration'
  | 'security'
  | 'site-content'
  | 'system-logs';

const ADMIN_GROUPS: Array<{
  label: string;
  items: Array<{ id: AdminSection; label: string; icon: ReactNode }>;
}> = [
  {
    label: 'WORKSPACE',
    items: [
      { id: 'admin-chat', label: 'Admin Chat', icon: <MessageSquare className="w-4 h-4" /> },
      { id: 'admin-memory', label: 'Memoria del Admin', icon: <Brain className="w-4 h-4" /> },
    ],
  },
  {
    label: 'OVERVIEW',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
      { id: 'activity', label: 'Actividad global', icon: <Activity className="w-4 h-4" /> },
      { id: 'statistics', label: 'Estadísticas', icon: <BarChart3 className="w-4 h-4" /> },
    ],
  },
  {
    label: 'AI INFRASTRUCTURE',
    items: [
      { id: 'models', label: 'Models', icon: <Boxes className="w-4 h-4" /> },
      { id: 'providers', label: 'Providers', icon: <Server className="w-4 h-4" /> },
      { id: 'inference-settings', label: 'Inference settings', icon: <SlidersHorizontal className="w-4 h-4" /> },
      { id: 'model-routing', label: 'Model routing', icon: <GitBranch className="w-4 h-4" /> },
    ],
  },
  {
    label: 'API MANAGEMENT',
    items: [
      { id: 'api-overview', label: 'API Overview', icon: <Code2 className="w-4 h-4" /> },
      { id: 'api-keys', label: 'API Keys', icon: <KeyRound className="w-4 h-4" /> },
      { id: 'projects', label: 'Projects', icon: <FolderKanban className="w-4 h-4" /> },
      { id: 'endpoints', label: 'Endpoints', icon: <Cpu className="w-4 h-4" /> },
      { id: 'usage', label: 'Usage', icon: <BarChart3 className="w-4 h-4" /> },
      { id: 'logs', label: 'Logs', icon: <FileText className="w-4 h-4" /> },
    ],
  },
  {
    label: 'USER MANAGEMENT',
    items: [
      { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
      { id: 'roles', label: 'Roles', icon: <UserCog className="w-4 h-4" /> },
      { id: 'api-users', label: 'Acceso API', icon: <KeyRound className="w-4 h-4" /> },
      { id: 'accounts', label: 'Accounts', icon: <Shield className="w-4 h-4" /> },
    ],
  },
  {
    label: 'SYSTEM',
    items: [
      { id: 'site-content', label: 'Sitio e Info', icon: <Globe className="w-4 h-4" /> },
      { id: 'configuration', label: 'Configuration', icon: <Settings className="w-4 h-4" /> },
      { id: 'security', label: 'Security', icon: <Shield className="w-4 h-4" /> },
      { id: 'system-logs', label: 'System logs', icon: <ScrollText className="w-4 h-4" /> },
    ],
  },
];

interface AdminLayoutProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  onBackToPublic: () => void;
  children: ReactNode;
}

export function AdminLayout({
  activeSection,
  onSelectSection,
  onBackToPublic,
  children,
}: AdminLayoutProps) {
  const { profile } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentLabel =
    ADMIN_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeSection)?.label ?? 'Dashboard';

  const sidebar = (isMobile: boolean) => {
    const narrow = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-[#111111] border-r border-[#242424]">
        <div
          className={`h-14 px-4 border-b border-[#242424] flex items-center shrink-0 ${
            narrow ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <KimiLogo size={24} />
            {!narrow && (
              <span className="font-display text-sm font-semibold text-[#F5F5F5] whitespace-nowrap truncate">
                Kimi Core Admin
              </span>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1 text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !narrow && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="p-1 text-[#737373] hover:text-[#F5F5F5] cursor-pointer"
                title="Contraer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Menú administrativo">
          {ADMIN_GROUPS.map((group) => (
            <div key={group.label}>
              {!narrow && (
                <p className="px-2.5 mb-1.5 text-[10px] font-semibold tracking-[0.09em] text-[#737373]">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectSection(item.id);
                        setMobileOpen(false);
                      }}
                      title={narrow ? item.label : undefined}
                      className={`w-full flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                        narrow ? 'justify-center py-2' : 'px-2.5 py-1.5'
                      } ${
                        active
                          ? 'bg-[#1D1D1D] text-[#F5F5F5]'
                          : 'text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#171717]'
                      }`}
                    >
                      <span className={active ? 'text-[#E53935]' : 'text-current'}>{item.icon}</span>
                      {!narrow && <span className="truncate whitespace-nowrap">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#242424] space-y-1 shrink-0">
          {narrow ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="w-full flex items-center justify-center p-2 rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1C1C1C] cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onBackToPublic}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#171717] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver al Chat público</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#090909] text-[#F5F5F5]">
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[252px]'
        }`}
      >
        {sidebar(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex animate-kimi-fade">
          <div className="w-[264px] max-w-[82vw] h-full shrink-0">{sidebar(true)}</div>
          <button
            type="button"
            className="flex-1 bg-black/70 cursor-pointer"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full">
        <header className="h-14 px-4 sm:px-6 border-b border-[#242424] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 -ml-1 rounded-md text-[#A3A3A3] hover:text-[#F5F5F5] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs text-[#737373] hidden sm:inline">Admin Console</span>
            <span className="text-[#333333] hidden sm:inline">/</span>
            <h1 className="font-display font-semibold text-sm text-[#F5F5F5] truncate">
              {currentLabel}
            </h1>
          </div>

          <span className="text-xs text-[#A3A3A3] truncate max-w-[200px]">
            {profile?.email} · <span className="text-[#E53935] font-mono">ADMIN</span>
          </span>
        </header>

        <main className="flex-1 min-h-0 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
