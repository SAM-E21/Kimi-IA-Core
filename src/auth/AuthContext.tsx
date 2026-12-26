import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiRequest, type PublicConfig } from '../api/client';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  preferred_model_id: string | null;
  response_style: 'equilibrado' | 'tecnico' | 'conciso';
}

export interface UserAiPreferences {
  avatarText: string;
  accentColor: string;
  aboutUser: string;
  customInstructions: string;
  tone: 'natural' | 'profesional' | 'cercano' | 'didactico';
  responseLength: 'breve' | 'media' | 'detallada';
  language: 'auto' | 'es' | 'en' | 'pt';
  useCustomPreferences: boolean;
}

export type UserRole = 'USER' | 'API_USER' | 'ADMIN';

export interface ApiAccessSummary {
  enabled: boolean;
  isSuspended: boolean;
  maxKeys: number;
  maxProjects: number;
  maxRateLimitPerMin: number;
  dailyRequestLimit: number;
  monthlyTokenLimit: number;
  monthlyBudgetUsd: number;
}

interface AuthContextValue {
  loading: boolean;
  config: PublicConfig | null;
  supabaseConfigured: boolean;
  aiConfigured: boolean;
  session: Session | null;
  accessToken: string | null;
  profile: UserProfile | null;
  preferences: UserAiPreferences | null;
  role: UserRole | null;
  isAdmin: boolean;
  hasApiAccess: boolean;
  apiAccess: ApiAccessSummary | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ error: string | null; message?: string }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null; message?: string }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserAiPreferences | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [apiAccess, setApiAccess] = useState<ApiAccessSummary | null>(null);

  const loadServerProfile = useCallback(async (token: string) => {
    try {
      const data = await apiRequest<{
        profile: UserProfile;
        preferences?: UserAiPreferences | null;
        role: UserRole;
        apiAccess?: ApiAccessSummary | null;
      }>('/api/profile', {
        token,
      });
      setProfile(data.profile);
      setPreferences(data.preferences ?? null);
      // El rol SIEMPRE proviene de la verificación del servidor contra PostgreSQL
      setRole(
        data.role === 'ADMIN' ? 'ADMIN' : data.role === 'API_USER' ? 'API_USER' : 'USER',
      );
      setApiAccess(data.apiAccess ?? null);
    } catch {
      setProfile(null);
      setPreferences(null);
      setRole(null);
      setApiAccess(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function bootstrap() {
      try {
        const publicConfig = await apiRequest<PublicConfig>('/api/config/public');
        if (!active) return;
        if (!publicConfig || typeof publicConfig !== 'object' || !publicConfig.services) {
          return;
        }
        setConfig(publicConfig);

        if (publicConfig.supabaseUrl && publicConfig.supabaseAnonKey) {
          const client = createClient(publicConfig.supabaseUrl, publicConfig.supabaseAnonKey, {
            auth: {
              persistSession: true,
              autoRefreshToken: true,
              detectSessionInUrl: true,
            },
          });
          setSupabase(client);

          const { data } = await client.auth.getSession();
          if (!active) return;
          setSession(data.session);
          if (data.session?.access_token) {
            await loadServerProfile(data.session.access_token);
          }

          const { data: sub } = client.auth.onAuthStateChange((_event, nextSession) => {
            if (!active) return;
            setSession(nextSession);
            if (nextSession?.access_token) {
              loadServerProfile(nextSession.access_token);
            } else {
              setProfile(null);
              setRole(null);
            }
          });
          unsubscribe = () => sub.subscription.unsubscribe();
        }
      } catch {
        // Servidor o red aún no disponible
      } finally {
        if (active) setLoading(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadServerProfile]);

  useEffect(() => {
    if (!session?.access_token) return;
    const handleFocus = () => {
      loadServerProfile(session.access_token);
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [session?.access_token, loadServerProfile]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!supabase) {
        return { error: 'Supabase Auth aún no está configurado en las variables de entorno del servidor.' };
      }
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        return { error: 'Correo o contraseña incorrectos, o cuenta no confirmada.' };
      }
      return { error: null };
    },
    [supabase],
  );

  const signUp = useCallback(
    async (email: string, password: string, displayName: string) => {
      if (!supabase) {
        return { error: 'Supabase Auth aún no está configurado en las variables de entorno del servidor.' };
      }
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { display_name: displayName.trim() },
        },
      });
      if (error) {
        return { error: error.message };
      }
      return {
        error: null,
        message: 'Cuenta creada. Revisa tu correo si tu proyecto de Supabase requiere confirmación.',
      };
    },
    [supabase],
  );

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setProfile(null);
    setPreferences(null);
    setRole(null);
    setApiAccess(null);
  }, [supabase]);

  const resetPassword = useCallback(
    async (email: string) => {
      if (!supabase) {
        return { error: 'Supabase Auth aún no está configurado en el servidor.' };
      }
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth`,
      });
      if (error) {
        return { error: error.message };
      }
      return {
        error: null,
        message: 'Si el correo está registrado, enviaremos un enlace de recuperación.',
      };
    },
    [supabase],
  );

  const refreshProfile = useCallback(async () => {
    if (session?.access_token) {
      await loadServerProfile(session.access_token);
    }
  }, [session, loadServerProfile]);

  return (
    <AuthContext.Provider
      value={{
        loading,
        config,
        supabaseConfigured: Boolean(config?.services?.supabaseConfigured),
        aiConfigured: Boolean(config?.services?.aiProviderConfigured),
        session,
        accessToken: session?.access_token ?? null,
        profile,
        preferences,
        role,
        isAdmin: role === 'ADMIN',
        hasApiAccess: role === 'API_USER' || role === 'ADMIN',
        apiAccess,
        signIn,
        signUp,
        signOut,
        resetPassword,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
