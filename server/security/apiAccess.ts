import { estimateUsageCostUsd } from '../config/pricing.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';

export type ApiScope = 'chat:write' | 'models:read' | 'usage:read';

export interface ApiUserGrant {
  userId: string;
  enabled: boolean;
  isSuspended: boolean;
  maxKeys: number;
  maxProjects: number;
  maxRateLimitPerMin: number;
  dailyRequestLimit: number; // 0 = ilimitado
  monthlyTokenLimit: number; // 0 = ilimitado
  monthlyBudgetUsd: number; // 0 = sin tope de presupuesto
  allowedScopes: ApiScope[];
  allowedModels: string[]; // [] = todos los modelos públicos habilitados
  notes: string;
  updatedBy: string | null;
  updatedAt: string;
}

export type ApiUserGrantMap = Record<string, ApiUserGrant>;

export const API_GRANTS_SETTINGS_KEY = 'api_user_access_v1';

export const ALL_DEVELOPER_SCOPES: ApiScope[] = ['chat:write', 'models:read', 'usage:read'];

export function defaultApiUserGrant(userId: string, enabled = false): ApiUserGrant {
  return {
    userId,
    enabled,
    isSuspended: false,
    maxKeys: 3,
    maxProjects: 2,
    maxRateLimitPerMin: 30,
    dailyRequestLimit: 200,
    monthlyTokenLimit: 500_000,
    monthlyBudgetUsd: 5,
    allowedScopes: ['chat:write', 'models:read', 'usage:read'],
    allowedModels: [],
    notes: '',
    updatedBy: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function loadApiUserGrants(): Promise<ApiUserGrantMap> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return {};

  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', API_GRANTS_SETTINGS_KEY)
    .maybeSingle();

  if (data?.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
    return data.value as ApiUserGrantMap;
  }
  return {};
}

export async function getApiUserGrant(userId: string): Promise<ApiUserGrant | null> {
  const grants = await loadApiUserGrants();
  return grants[userId] ?? null;
}

export async function saveApiUserGrant(
  userId: string,
  grant: ApiUserGrant,
  actorUserId: string,
): Promise<ApiUserGrant> {
  const supabase = getSupabaseAdmin()!;
  const grants = await loadApiUserGrants();
  const normalized: ApiUserGrant = {
    ...grant,
    userId,
    updatedBy: actorUserId,
    updatedAt: new Date().toISOString(),
  };
  grants[userId] = normalized;

  const { error } = await supabase.from('system_settings').upsert({
    key: API_GRANTS_SETTINGS_KEY,
    value: grants,
    description: 'Permisos y límites por usuario para el Portal API (API_USER).',
    updated_by: actorUserId,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw error;
  }
  return normalized;
}

export async function getOwnerUsageWindow(userId: string): Promise<{
  todayRequests: number;
  monthRequests: number;
  monthTokens: number;
  monthPromptTokens: number;
  monthCompletionTokens: number;
  monthCostUsd: number;
  activeKeysCount: number;
  projectsCount: number;
}> {
  const supabase = getSupabaseAdmin()!;
  const now = new Date();
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [projectsRes, keysRes] = await Promise.all([
    supabase.from('projects').select('id').eq('created_by', userId),
    supabase.from('api_keys').select('id, status').eq('created_by', userId),
  ]);

  const projectIds = (projectsRes.data ?? []).map((p) => p.id);
  const keyIds = (keysRes.data ?? []).map((k) => k.id);
  const activeKeysCount = (keysRes.data ?? []).filter((k) => k.status === 'active').length;

  if (keyIds.length === 0 && projectIds.length === 0) {
    return {
      todayRequests: 0,
      monthRequests: 0,
      monthTokens: 0,
      monthPromptTokens: 0,
      monthCompletionTokens: 0,
      monthCostUsd: 0,
      activeKeysCount,
      projectsCount: projectIds.length,
    };
  }

  let logs: Array<{
    model_id: string;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    created_at: string;
  }> = [];

  if (keyIds.length > 0) {
    const { data } = await supabase
      .from('usage_logs')
      .select('model_id, prompt_tokens, completion_tokens, total_tokens, created_at')
      .in('api_key_id', keyIds)
      .gte('created_at', startOfMonth.toISOString())
      .limit(5000);
    logs = (data ?? []) as typeof logs;
  } else if (projectIds.length > 0) {
    const { data } = await supabase
      .from('usage_logs')
      .select('model_id, prompt_tokens, completion_tokens, total_tokens, created_at')
      .in('project_id', projectIds)
      .gte('created_at', startOfMonth.toISOString())
      .limit(5000);
    logs = (data ?? []) as typeof logs;
  }

  let todayRequests = 0;
  let monthRequests = 0;
  let monthTokens = 0;
  let monthPromptTokens = 0;
  let monthCompletionTokens = 0;
  let monthCostUsd = 0;
  const startOfDayIso = startOfDay.toISOString();

  for (const row of logs) {
    monthRequests += 1;
    if (row.created_at >= startOfDayIso) {
      todayRequests += 1;
    }
    const pTok = Number(row.prompt_tokens || 0);
    const cTok = Number(row.completion_tokens || 0);
    monthPromptTokens += pTok;
    monthCompletionTokens += cTok;
    monthTokens += Number(row.total_tokens || pTok + cTok);
    monthCostUsd += estimateUsageCostUsd(row.model_id, pTok, cTok);
  }

  return {
    todayRequests,
    monthRequests,
    monthTokens,
    monthPromptTokens,
    monthCompletionTokens,
    monthCostUsd: Number(monthCostUsd.toFixed(6)),
    activeKeysCount,
    projectsCount: projectIds.length,
  };
}
