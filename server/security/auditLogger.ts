import { getSupabaseAdmin } from '../db/supabase.ts';

export interface UsageLogInput {
  source: 'web_chat' | 'api_v1' | 'agent_chat';
  userId?: string | null;
  projectId?: string | null;
  apiKeyId?: string | null;
  agentId?: string | null;
  providerId: string;
  modelId: string;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  errorMessage?: string | null;
}

export async function recordUsageLog(input: UsageLogInput): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;

  try {
    await supabase.from('usage_logs').insert({
      source: input.source,
      user_id: input.userId ?? null,
      project_id: input.projectId ?? null,
      api_key_id: input.apiKeyId ?? null,
      agent_id: input.agentId ?? null,
      provider_id: input.providerId,
      model_id: input.modelId,
      endpoint: input.endpoint,
      status_code: input.statusCode,
      latency_ms: Math.max(0, Math.round(input.latencyMs)),
      prompt_tokens: Math.max(0, Math.round(input.promptTokens)),
      completion_tokens: Math.max(0, Math.round(input.completionTokens)),
      total_tokens: Math.max(0, Math.round(input.promptTokens + input.completionTokens)),
      error_message: input.errorMessage ? input.errorMessage.slice(0, 500) : null,
    });
  } catch {
    // El fallo en telemetría no debe romper la respuesta principal
  }
}

export async function recordAdminAudit(input: {
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;

  try {
    await supabase.from('admin_audit_logs').insert({
      actor_user_id: input.actorUserId,
      actor_email: input.actorEmail,
      action: input.action,
      target_type: input.targetType,
      target_id: input.targetId ?? null,
      metadata: input.metadata ?? {},
    });
  } catch {
    // noop
  }
}
