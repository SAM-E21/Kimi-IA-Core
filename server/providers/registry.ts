import { getEnv } from '../config/env.ts';
import { getSupabaseAdmin } from '../db/supabase.ts';
import { findCustomModelRoute } from '../security/customProviders.ts';
import { CustomProviderAdapter } from './customAdapter.ts';
import { GeminiProviderAdapter } from './geminiAdapter.ts';
import { KimiClusterAdapter } from './kimiAdapter.ts';
import { OpenAIProviderAdapter } from './openaiAdapter.ts';
import type { IAIProviderAdapter, ProviderId } from './types.ts';

const ADAPTERS: Record<string, IAIProviderAdapter> = {
  gemini: new GeminiProviderAdapter(),
  openai: new OpenAIProviderAdapter(),
  kimi: new KimiClusterAdapter(),
};

export interface ResolvedModelRoute {
  adapter: IAIProviderAdapter;
  logicalModelId: string;
  apiId: string;
  providerModelName: string;
  providerId: ProviderId;
}

export function getProviderAdapter(id: ProviderId): IAIProviderAdapter | undefined {
  return ADAPTERS[id];
}

export function listAdaptersStatus() {
  return Object.keys(ADAPTERS).map((id) => ({
    id,
    name: ADAPTERS[id].name,
    configured: ADAPTERS[id].isConfigured(),
  }));
}

/**
 * Resuelve un alias de modelo lógico (ej. `kimi-core-general`, `core/general` o `cp:groq:...`)
 * al adaptador y nombre de modelo real del proveedor activo (integrado o personalizado).
 */
export async function resolveModelRoute(requestedModelId?: string | null): Promise<ResolvedModelRoute> {
  const env = getEnv();
  const supabase = getSupabaseAdmin();

  // 1. Proveedores personalizados (si el modelo solicitado coincide o si un modelo personalizado es default global)
  const customMatch = await findCustomModelRoute(requestedModelId);
  if (customMatch) {
    return {
      adapter: new CustomProviderAdapter({
        id: customMatch.provider.id,
        name: customMatch.provider.name,
        protocol: customMatch.provider.protocol,
        baseUrl: customMatch.provider.baseUrl,
        apiKey: customMatch.apiKey,
      }),
      logicalModelId: customMatch.model.id,
      apiId: customMatch.model.api_id,
      providerModelName: customMatch.model.provider_model_name,
      providerId: customMatch.provider.id,
    };
  }

  // 2. Modelos integrados registrados en Supabase
  if (supabase) {
    if (requestedModelId) {
      let modelRow = (
        await supabase
          .from('models')
          .select('id, api_id, provider_id, provider_model_name, is_enabled')
          .eq('id', requestedModelId)
          .maybeSingle()
      ).data;

      if (!modelRow) {
        modelRow = (
          await supabase
            .from('models')
            .select('id, api_id, provider_id, provider_model_name, is_enabled')
            .eq('api_id', requestedModelId)
            .maybeSingle()
        ).data;
      }

      if (modelRow && modelRow.is_enabled) {
        const providerId = modelRow.provider_id as ProviderId;
        const adapter = ADAPTERS[providerId];
        if (adapter) {
          return {
            adapter,
            logicalModelId: modelRow.id,
            apiId: modelRow.api_id,
            providerModelName: modelRow.provider_model_name,
            providerId,
          };
        }
      }
    }

    const { data: defaultModel } = await supabase
      .from('models')
      .select('id, api_id, provider_id, provider_model_name, is_enabled')
      .eq('is_enabled', true)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (defaultModel) {
      const providerId = defaultModel.provider_id as ProviderId;
      const adapter = ADAPTERS[providerId];
      if (adapter) {
        return {
          adapter,
          logicalModelId: defaultModel.id,
          apiId: defaultModel.api_id,
          providerModelName: defaultModel.provider_model_name,
          providerId,
        };
      }
    }
  }

  // 3. Fallback de entorno si Supabase aún no está configurado
  const fallbackMap: Record<string, { providerId: ProviderId; providerModelName: string }> = {
    'kimi-core-general': { providerId: 'gemini', providerModelName: 'gemini-helium' },
    'core/general': { providerId: 'gemini', providerModelName: 'gemini-helium' },
    'kimi-core-fast': { providerId: 'gemini', providerModelName: 'gemini-3.5-flash-lite' },
    'core/fast': { providerId: 'gemini', providerModelName: 'gemini-3.5-flash-lite' },
    'openai-general': { providerId: 'openai', providerModelName: 'gpt-4.1-mini' },
    'kimi-core-1': { providerId: 'kimi', providerModelName: 'kimi-core-1' },
  };

  if (requestedModelId && fallbackMap[requestedModelId]) {
    const mapped = fallbackMap[requestedModelId];
    return {
      adapter: ADAPTERS[mapped.providerId],
      logicalModelId: requestedModelId,
      apiId: requestedModelId,
      providerModelName: mapped.providerModelName,
      providerId: mapped.providerId,
    };
  }

  const providerId = env.activeAiProvider;
  return {
    adapter: ADAPTERS[providerId],
    logicalModelId: 'kimi-core-general',
    apiId: 'core/general',
    providerModelName: env.defaultAiModel || 'gemini-helium',
    providerId,
  };
}
