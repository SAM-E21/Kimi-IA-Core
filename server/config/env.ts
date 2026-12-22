export interface ServerEnv {
  port: number;
  nodeEnv: string;
  appUrl: string;
  corsAllowedOrigins: string[];
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  geminiApiKey: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  kimiClusterUrl: string;
  kimiClusterApiKey: string;
  activeAiProvider: 'gemini' | 'openai' | 'kimi';
  defaultAiModel: string;
  adminBootstrapSecret: string;
  apiKeyPepper: string;
}

function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const dashboardMatch = trimmed.match(/^https?:\/\/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashboardMatch) {
    return `https://${dashboardMatch[1]}.supabase.co`;
  }
  return trimmed;
}

export function getEnv(): ServerEnv {
  const rawProvider = (process.env.ACTIVE_AI_PROVIDER || 'gemini').toLowerCase();
  const activeAiProvider: 'gemini' | 'openai' | 'kimi' =
    rawProvider === 'openai' || rawProvider === 'kimi' ? rawProvider : 'gemini';

  const corsRaw = process.env.CORS_ALLOWED_ORIGINS || '';
  const corsAllowedOrigins = corsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: Number(process.env.PORT || 3000),
    nodeEnv: process.env.NODE_ENV || 'development',
    appUrl: process.env.APP_URL || 'http://localhost:3000',
    corsAllowedOrigins,
    supabaseUrl: normalizeSupabaseUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''),
    supabaseAnonKey: (
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim(),
    supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    geminiApiKey: (process.env.KIMI_GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim(),
    openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
    openaiBaseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    kimiClusterUrl: (process.env.KIMI_CLUSTER_URL || '').replace(/\/+$/, ''),
    kimiClusterApiKey: (process.env.KIMI_CLUSTER_API_KEY || '').trim(),
    activeAiProvider,
    defaultAiModel: (process.env.DEFAULT_AI_MODEL || 'gemini-helium').trim(),
    adminBootstrapSecret: (process.env.ADMIN_BOOTSTRAP_SECRET || '').trim(),
    apiKeyPepper: (process.env.API_KEY_PEPPER || '').trim(),
  };
}

export function getServiceStatus() {
  const env = getEnv();
  return {
    supabaseConfigured: Boolean(
      env.supabaseUrl && env.supabaseAnonKey && env.supabaseServiceRoleKey,
    ),
    supabaseClientConfigured: Boolean(env.supabaseUrl && env.supabaseAnonKey),
    geminiConfigured: Boolean(env.geminiApiKey),
    openaiConfigured: Boolean(env.openaiApiKey),
    kimiClusterConfigured: Boolean(env.kimiClusterUrl && env.kimiClusterApiKey),
    bootstrapSecretConfigured: Boolean(env.adminBootstrapSecret),
    activeProvider: env.activeAiProvider,
    defaultModel: env.defaultAiModel,
  };
}
