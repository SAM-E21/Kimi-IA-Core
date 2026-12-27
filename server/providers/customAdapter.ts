import {
  assertSafeProviderBaseUrl,
  redactSecret,
  type CustomProviderProtocol,
} from '../security/customProviders.ts';
import {
  estimateTokens,
  type ChatAttachment,
  type IAIProviderAdapter,
  type ProviderChatRequest,
  type ProviderChatResult,
  type UnifiedChatMessage,
} from './types.ts';

function decodeTextAttachment(att: ChatAttachment): string {
  try {
    if (att.data.startsWith('data:')) {
      const idx = att.data.indexOf(',');
      return idx >= 0 ? Buffer.from(att.data.slice(idx + 1), 'base64').toString('utf8') : att.data;
    }
    return att.data;
  } catch {
    return '';
  }
}

function buildOpenAIMessages(request: ProviderChatRequest) {
  const out: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }> = [];
  if (request.systemInstruction) {
    out.push({ role: 'system', content: request.systemInstruction });
  }

  for (const m of request.messages) {
    if (m.role === 'system') continue;
    const atts = m.attachments ?? [];
    if (m.role === 'user' && atts.length > 0) {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) {
        parts.push({ type: 'text', text: m.content });
      }
      for (const att of atts) {
        if (att.kind === 'image') {
          const url = att.data.startsWith('data:')
            ? att.data
            : `data:${att.mimeType};base64,${att.data}`;
          parts.push({ type: 'image_url', image_url: { url } });
        } else if (att.kind === 'text') {
          parts.push({
            type: 'text',
            text: `\n\n[Archivo adjunto: ${att.name}]\n${decodeTextAttachment(att).slice(0, 12000)}`,
          });
        }
      }
      out.push({ role: 'user', content: parts.length > 0 ? parts : m.content });
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

function buildGeminiContents(messages: UnifiedChatMessage[]) {
  return messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) {
        parts.push({ text: m.content });
      }
      for (const att of m.attachments ?? []) {
        if (att.kind === 'text') {
          parts.push({
            text: `\n\n[Archivo adjunto: ${att.name}]\n${decodeTextAttachment(att).slice(0, 16000)}`,
          });
        } else {
          const base64 = att.data.includes(',') ? att.data.slice(att.data.indexOf(',') + 1) : att.data;
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: base64,
            },
          });
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: parts.length > 0 ? parts : [{ text: '' }],
      };
    });
}

export class CustomProviderAdapter implements IAIProviderAdapter {
  readonly id: string;
  readonly name: string;
  private readonly protocol: CustomProviderProtocol;
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(opts: {
    id: string;
    name: string;
    protocol: CustomProviderProtocol;
    baseUrl: string;
    apiKey: string;
  }) {
    this.id = opts.id;
    this.name = opts.name;
    this.protocol = opts.protocol;
    this.baseUrl = opts.baseUrl;
    this.apiKey = opts.apiKey;
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  async complete(request: ProviderChatRequest): Promise<ProviderChatResult> {
    const start = Date.now();
    const safeBaseUrl = await assertSafeProviderBaseUrl(this.baseUrl);
    if (!this.apiKey) {
      throw new Error(`El proveedor ${this.name} no tiene API Key configurada.`);
    }

    if (this.protocol === 'gemini_compatible') {
      const endpoint = `${safeBaseUrl}/models/${encodeURIComponent(request.model)}:generateContent`;
      const body: Record<string, unknown> = {
        contents: buildGeminiContents(request.messages),
      };
      if (request.systemInstruction) {
        body.systemInstruction = { parts: [{ text: request.systemInstruction }] };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'x-goog-api-key': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(60_000),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `${this.name} devolvió HTTP ${response.status}. ${redactSecret(detail, this.apiKey)}`,
        );
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const content =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('') ?? '';

      return {
        content,
        providerId: this.id,
        model: request.model,
        promptTokens:
          data.usageMetadata?.promptTokenCount ?? estimateTokens(JSON.stringify(request.messages)),
        completionTokens:
          data.usageMetadata?.candidatesTokenCount ?? estimateTokens(content),
        latencyMs: Date.now() - start,
      };
    }

    // OpenAI compatible
    const endpoint = `${safeBaseUrl}/chat/completions`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: request.model,
        messages: buildOpenAIMessages(request),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `${this.name} devolvió HTTP ${response.status}. ${redactSecret(detail, this.apiKey)}`,
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const rawContent = data.choices?.[0]?.message?.content;
    const content =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent.map((p) => p.text ?? '').join('')
          : '';

    return {
      content,
      providerId: this.id,
      model: request.model,
      promptTokens:
        data.usage?.prompt_tokens ?? estimateTokens(JSON.stringify(request.messages)),
      completionTokens: data.usage?.completion_tokens ?? estimateTokens(content),
      latencyMs: Date.now() - start,
    };
  }

  async stream(
    request: ProviderChatRequest,
    onDelta: (textChunk: string) => void,
  ): Promise<ProviderChatResult> {
    const start = Date.now();
    const safeBaseUrl = await assertSafeProviderBaseUrl(this.baseUrl);
    if (!this.apiKey) {
      throw new Error(`El proveedor ${this.name} no tiene API Key configurada.`);
    }

    if (this.protocol === 'gemini_compatible') {
      const endpoint = `${safeBaseUrl}/models/${encodeURIComponent(request.model)}:streamGenerateContent?alt=sse`;
      const body: Record<string, unknown> = {
        contents: buildGeminiContents(request.messages),
      };
      if (request.systemInstruction) {
        body.systemInstruction = { parts: [{ text: request.systemInstruction }] };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'x-goog-api-key': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(90_000),
      });

      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `Error en stream de ${this.name} (HTTP ${response.status}). ${redactSecret(detail, this.apiKey)}`,
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullContent = '';
      let promptTokens = 0;
      let completionTokens = 0;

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
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
            };
            const text =
              parsed.candidates?.[0]?.content?.parts
                ?.map((p) => p.text ?? '')
                .join('') ?? '';
            if (text) {
              fullContent += text;
              onDelta(text);
            }
            if (parsed.usageMetadata?.promptTokenCount) {
              promptTokens = parsed.usageMetadata.promptTokenCount;
            }
            if (parsed.usageMetadata?.candidatesTokenCount) {
              completionTokens = parsed.usageMetadata.candidatesTokenCount;
            }
          } catch {
            // Ignora líneas SSE parciales
          }
        }
      }

      return {
        content: fullContent,
        providerId: this.id,
        model: request.model,
        promptTokens: promptTokens || estimateTokens(JSON.stringify(request.messages)),
        completionTokens: completionTokens || estimateTokens(fullContent),
        latencyMs: Date.now() - start,
      };
    }

    // OpenAI compatible SSE
    const endpoint = `${safeBaseUrl}/chat/completions`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: request.model,
        messages: buildOpenAIMessages(request),
        stream: true,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(90_000),
    });

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Error en stream de ${this.name} (HTTP ${response.status}). ${redactSecret(detail, this.apiKey)}`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let promptTokens = 0;
    let completionTokens = 0;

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
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const chunk = parsed.choices?.[0]?.delta?.content;
          if (chunk) {
            fullContent += chunk;
            onDelta(chunk);
          }
          if (parsed.usage?.prompt_tokens) promptTokens = parsed.usage.prompt_tokens;
          if (parsed.usage?.completion_tokens) completionTokens = parsed.usage.completion_tokens;
        } catch {
          // Ignora fragmentos SSE incompletos
        }
      }
    }

    return {
      content: fullContent,
      providerId: this.id,
      model: request.model,
      promptTokens: promptTokens || estimateTokens(JSON.stringify(request.messages)),
      completionTokens: completionTokens || estimateTokens(fullContent),
      latencyMs: Date.now() - start,
    };
  }
}
