import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api/client';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { AdminGuard, ApiPortalGuard } from './components/auth/ProtectedRoute';
import { ToastContainer } from './components/ui/ToastContainer';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useToast } from './hooks/useToast';
import { AdminLayout, type AdminSection } from './layouts/AdminLayout';
import { PublicLayout, type PublicRoute } from './layouts/PublicLayout';
import { AdminApiPage } from './pages/admin/AdminApiPage';
import { AdminApiUsersPage } from './pages/admin/AdminApiUsersPage';
import { AdminChatPage } from './pages/admin/AdminChatPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminInfrastructurePage } from './pages/admin/AdminInfrastructurePage';
import { AdminSiteContentPage } from './pages/admin/AdminSiteContentPage';
import { AdminUsersSystemPage } from './pages/admin/AdminUsersSystemPage';
import { AuthPage } from './pages/auth/AuthPage';
import { DeveloperApiPage } from './pages/developer/DeveloperApiPage';
import { AccountPage } from './pages/public/AccountPage';
import { AgentsPage } from './pages/public/AgentsPage';
import { InfoPortalPage, type InfoTab } from './pages/public/InfoPortalPage';
import { PublicChatPage, type AgentItem } from './pages/public/PublicChatPage';

type AppArea = 'public' | 'auth' | 'admin';

function resolvePath(): { area: AppArea; publicRoute: PublicRoute; infoTab?: InfoTab } {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/admin')) return { area: 'admin', publicRoute: 'chat' };
  if (path.startsWith('/auth') || path.startsWith('/login')) return { area: 'auth', publicRoute: 'chat' };
  if (path.startsWith('/agents')) return { area: 'public', publicRoute: 'agents' };
  if (path.startsWith('/modelos') || path.startsWith('/models')) {
    return { area: 'public', publicRoute: 'info', infoTab: 'models' };
  }
  if (path.startsWith('/blog') || path.startsWith('/novedades') || path.startsWith('/avances')) {
    return { area: 'public', publicRoute: 'info', infoTab: 'blog' };
  }
  if (path.startsWith('/terminos') || path.startsWith('/terms') || path.startsWith('/privacidad')) {
    return { area: 'public', publicRoute: 'info', infoTab: 'terms' };
  }
  if (path.startsWith('/info') || path.startsWith('/about') || path.startsWith('/sobre-nosotros')) {
    return { area: 'public', publicRoute: 'info', infoTab: 'about' };
  }
  if (path.startsWith('/developer') || path.startsWith('/api-portal')) {
    return { area: 'public', publicRoute: 'api' };
  }
  if (path.startsWith('/account')) return { area: 'public', publicRoute: 'account' };
  return { area: 'public', publicRoute: 'chat' };
}

function KimiCoreShell() {
  const { session, accessToken } = useAuth();
  const { toasts, pushToast, dismissToast } = useToast();

  const initial = resolvePath();
  const [area, setArea] = useState<AppArea>(initial.area);
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(initial.publicRoute);
  const [infoTab, setInfoTab] = useState<InfoTab>(initial.infoTab ?? 'about');
  const [adminSection, setAdminSection] = useState<AdminSection>('dashboard');

  const [localAgents, setLocalAgents] = useLocalStorage<AgentItem[]>('kimi_local_agents_v1', []);
  const [serverAgents, setServerAgents] = useState<AgentItem[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const navigate = useCallback((nextPath: string, nextArea: AppArea, nextPublic?: PublicRoute) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setArea(nextArea);
    if (nextPublic) setPublicRoute(nextPublic);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = resolvePath();
      setArea(next.area);
      setPublicRoute(next.publicRoute);
      if (next.infoTab) setInfoTab(next.infoTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!session || !accessToken) {
      setServerAgents([]);
      return;
    }
    apiRequest<{ agents: AgentItem[] }>('/api/agents', { token: accessToken })
      .then((res) => setServerAgents(res.agents))
      .catch(() => undefined);
  }, [session, accessToken]);

  const activeAgents = session ? serverAgents : localAgents;
  const handleAgentsChange = (next: AgentItem[]) => {
    if (session) setServerAgents(next);
    else setLocalAgents(next);
  };

  if (area === 'auth') {
    return (
      <>
        <AuthPage
          onSuccess={() => navigate('/', 'public', 'chat')}
          onContinuePreview={() => navigate('/', 'public', 'chat')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (area === 'admin') {
    return (
      <>
        <AdminGuard
          onGoPublic={() => navigate('/', 'public', 'chat')}
          onGoAuth={() => navigate('/auth', 'auth')}
          onGoApiPortal={() => navigate('/developer', 'public', 'api')}
        >
          <AdminLayout
            activeSection={adminSection}
            onSelectSection={setAdminSection}
            onBackToPublic={() => navigate('/', 'public', 'chat')}
          >
            {(adminSection === 'admin-chat' || adminSection === 'admin-memory') && (
              <AdminChatPage mode={adminSection} onNotify={pushToast} />
            )}

            {(adminSection === 'dashboard' ||
              adminSection === 'activity' ||
              adminSection === 'statistics') && (
              <AdminDashboardPage mode={adminSection} />
            )}

            {(adminSection === 'models' ||
              adminSection === 'providers' ||
              adminSection === 'inference-settings' ||
              adminSection === 'model-routing') && (
              <AdminInfrastructurePage mode={adminSection} onNotify={pushToast} />
            )}

            {(adminSection === 'api-overview' ||
              adminSection === 'api-keys' ||
              adminSection === 'projects' ||
              adminSection === 'endpoints') && (
              <AdminApiPage mode={adminSection} onNotify={pushToast} />
            )}

            {adminSection === 'api-users' && (
              <AdminApiUsersPage onNotify={pushToast} />
            )}

            {adminSection === 'site-content' && (
              <AdminSiteContentPage onNotify={pushToast} />
            )}

            {(adminSection === 'users' ||
              adminSection === 'roles' ||
              adminSection === 'accounts' ||
              adminSection === 'usage' ||
              adminSection === 'logs' ||
              adminSection === 'configuration' ||
              adminSection === 'security' ||
              adminSection === 'system-logs') && (
              <AdminUsersSystemPage mode={adminSection} onNotify={pushToast} />
            )}
          </AdminLayout>
        </AdminGuard>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <PublicLayout
        activeRoute={publicRoute}
        onNavigate={(route) => {
          const pathMap: Record<PublicRoute, string> = {
            chat: '/',
            agents: '/agents',
            info: '/info',
            api: '/developer',
            account: '/account',
          };
          if (route === 'info') setInfoTab('about');
          navigate(pathMap[route], 'public', route);
        }}
        onOpenAuth={() => navigate('/auth', 'auth')}
        onOpenAdmin={() => navigate('/admin', 'admin')}
      >
        {publicRoute === 'chat' && (
          <PublicChatPage
            selectedAgentId={selectedAgentId}
            onSelectAgent={setSelectedAgentId}
            agents={activeAgents}
            onGoToAgents={() => navigate('/agents', 'public', 'agents')}
            onOpenAuth={() => navigate('/auth', 'auth')}
            onNotify={pushToast}
          />
        )}

        {publicRoute === 'agents' && (
          <AgentsPage
            agents={activeAgents}
            onAgentsChange={handleAgentsChange}
            onStartChatWithAgent={(agentId) => {
              setSelectedAgentId(agentId);
              navigate('/', 'public', 'chat');
            }}
            onNotify={pushToast}
          />
        )}

        {publicRoute === 'info' && (
          <InfoPortalPage
            initialTab={infoTab}
            onTabChange={(nextTab) => {
              setInfoTab(nextTab);
              const tabPaths: Record<InfoTab, string> = {
                about: '/info',
                models: '/modelos',
                blog: '/blog',
                terms: '/terminos',
              };
              if (window.location.pathname !== tabPaths[nextTab]) {
                window.history.pushState({}, '', tabPaths[nextTab]);
              }
            }}
            onStartChat={() => navigate('/', 'public', 'chat')}
          />
        )}

        {publicRoute === 'api' && (
          <ApiPortalGuard
            onGoPublic={() => navigate('/', 'public', 'chat')}
            onGoAuth={() => navigate('/auth', 'auth')}
          >
            <DeveloperApiPage onNotify={pushToast} />
          </ApiPortalGuard>
        )}

        {publicRoute === 'account' &&
          (session ? (
            <AccountPage onNotify={pushToast} />
          ) : (
            <AuthPage
              onSuccess={() => navigate('/account', 'public', 'account')}
              onContinuePreview={() => navigate('/', 'public', 'chat')}
            />
          ))}
      </PublicLayout>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <KimiCoreShell />
    </AuthProvider>
  );
}
