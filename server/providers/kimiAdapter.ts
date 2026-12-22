import { getEnv } from '../config/env.ts';
import {
  estimateTokens,
  type IAIProviderAdapter,
  type ProviderChatRequest,
  type ProviderChatResult,
} from './types.ts';

/**
 * Adaptador preparado para el futuro clúster de inferencia propio de KimiTech.
 * Espera un endpoint compatible con `/v1/chat/completions`.
 */
export class KimiClusterAdapter implements IAIProviderAdapter {
  readonly id = 'kimi' as const;
  readonly name = 'Kimi IA Cluster';

  isConfigured(): boolean {
    const { kimiClusterUrl, kimiClusterApiKey } = getEnv();
    return Boolean(kimiClusterUrl && kimiClusterApiKey);
  }

  async complete(request: ProviderChatRequest): Promise<ProviderChatResult> {
    const start = Date.now();
    const { kimiClusterUrl, kimiClusterApiKey } = getEnv();
    if (!kimiClusterUrl || !kimiClusterApiKey) {
      throw new Error(
        'El clúster propio Kimi IA aún no está configurado (define KIMI_CLUSTER_URL y KIMI_CLUSTER_API_KEY).',
      );
    }

    const response = await fetch(`${kimiClusterUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kimiClusterApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: request.model || 'kimi-core-1',
        messages: [
          ...(request.systemInstruction
            ? [{ role: 'system', content: request.systemInstruction }]
            : []),
          ...request.messages.filter((m) => m.role !== 'system'),
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Kimi IA Cluster respondió HTTP ${response.status}.`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = data.choices?.[0]?.message?.content ?? '';

    return {
      content,
      providerId: this.id,
      model: request.model || 'kimi-core-1',
      promptTokens: data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(request.messages)),
      completionTokens: data.usage?.completion_tokens ?? estimateTokens(content),
      latencyMs: Date.now() - start,
    };
  }

  async stream(
    request: ProviderChatRequest,
    onDelta: (textChunk: string) => void,
  ): Promise<ProviderChatResult> {
    const result = await this.complete(request);
    if (result.content) {
      onDelta(result.content);
    }
    return result;
  }
}
