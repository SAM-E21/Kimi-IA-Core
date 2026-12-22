import { getEnv } from '../config/env.ts';
import {
  estimateTokens,
  type IAIProviderAdapter,
  type ProviderChatRequest,
  type ProviderChatResult,
} from './types.ts';

function buildOpenAIMessages(request: ProviderChatRequest) {
  const msgs: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (request.systemInstruction) {
    msgs.push({ role: 'system', content: request.systemInstruction });
  }
  for (const m of request.messages) {
    if (m.role !== 'system') {
      msgs.push({ role: m.role, content: m.content });
    }
  }
  return msgs;
}

export class OpenAIProviderAdapter implements IAIProviderAdapter {
  readonly id = 'openai' as const;
  readonly name = 'OpenAI';

  isConfigured(): boolean {
    return Boolean(getEnv().openaiApiKey);
  }

  async complete(request: ProviderChatRequest): Promise<ProviderChatResult> {
    const start = Date.now();
    const { openaiApiKey, openaiBaseUrl } = getEnv();
    if (!openaiApiKey) {
      throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno del servidor.');
    }

    const modelName = request.model || 'gpt-4.1-mini';
    const response = await fetch(`${openaiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: modelName,
        messages: buildOpenAIMessages(request),
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`OpenAI devolvió HTTP ${response.status}. ${detail.slice(0, 200)}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = data.choices?.[0]?.message?.content ?? '';

    return {
      content,
      providerId: this.id,
      model: modelName,
      promptTokens: data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(request.messages)),
      completionTokens: data.usage?.completion_tokens ?? estimateTokens(content),
      latencyMs: Date.now() - start,
    };
  }

  async stream(
    request: ProviderChatRequest,
    onDelta: (textChunk: string) => void,
  ): Promise<ProviderChatResult> {
    const start = Date.now();
    const { openaiApiKey, openaiBaseUrl } = getEnv();
    if (!openaiApiKey) {
      throw new Error('OPENAI_API_KEY no está configurada en las variables de entorno del servidor.');
    }

    const modelName = request.model || 'gpt-4.1-mini';
    const response = await fetch(`${openaiBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: modelName,
        messages: buildOpenAIMessages(request),
        stream: true,
      }),
    });

    if (!response.ok || !response.body) {
      throw new Error(`Error al iniciar stream con OpenAI (HTTP ${response.status}).`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const chunk = parsed.choices?.[0]?.delta?.content;
          if (chunk) {
            fullContent += chunk;
            onDelta(chunk);
          }
        } catch {
          // Ignora fragmentos SSE incompletos
        }
      }
    }

    return {
      content: fullContent,
      providerId: this.id,
      model: modelName,
      promptTokens: estimateTokens(JSON.stringify(request.messages)),
      completionTokens: estimateTokens(fullContent),
      latencyMs: Date.now() - start,
    };
  }
}
