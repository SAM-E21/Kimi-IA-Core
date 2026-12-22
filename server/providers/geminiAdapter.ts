import { GoogleGenAI } from '@google/genai';
import { getEnv } from '../config/env.ts';
import {
  estimateTokens,
  type ChatAttachment,
  type IAIProviderAdapter,
  type ProviderChatRequest,
  type ProviderChatResult,
  type ThinkingLevel,
} from './types.ts';

function getClient() {
  const { geminiApiKey } = getEnv();
  if (!geminiApiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el servidor.');
  }
  const cleanKey = geminiApiKey.replace(/^["']|["']$/g, '').trim();
  return new GoogleGenAI({
    apiKey: cleanKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string }
  | { type: 'video'; mime_type: string; data: string };

function mapAttachmentToBlock(att: ChatAttachment): InteractionContentBlock {
  if (att.kind === 'image') {
    return { type: 'image', mime_type: att.mimeType, data: att.data };
  }
  if (att.kind === 'audio') {
    return { type: 'audio', mime_type: att.mimeType, data: att.data };
  }
  if (att.kind === 'video') {
    return { type: 'video', mime_type: att.mimeType, data: att.data };
  }
  if (att.kind === 'document' && att.mimeType === 'application/pdf') {
    return { type: 'document', mime_type: 'application/pdf', data: att.data };
  }
  // Plain text / code / markdown / CSV / JSON
  return {
    type: 'text',
    text: `[Archivo adjunto: ${att.name} (${att.mimeType})]\n${att.data}\n[Fin del archivo adjunto]`,
  };
}

function buildInputPayload(messages: ProviderChatRequest['messages']) {
  const conversationMessages = messages.filter((m) => m.role !== 'system');
  if (conversationMessages.length === 1 && conversationMessages[0].role === 'user') {
    const only = conversationMessages[0];
    if (!only.attachments || only.attachments.length === 0) {
      return only.content;
    }
    const blocks: InteractionContentBlock[] = [
      ...only.attachments.map(mapAttachmentToBlock),
      { type: 'text', text: only.content || 'Analiza los archivos adjuntos.' },
    ];
    return blocks;
  }

  return conversationMessages.map((msg) => {
    const contentBlocks: InteractionContentBlock[] = [];
    if (msg.role === 'user' && msg.attachments && msg.attachments.length > 0) {
      contentBlocks.push(...msg.attachments.map(mapAttachmentToBlock));
    }
    contentBlocks.push({ type: 'text', text: msg.content });
    return {
      type: msg.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: contentBlocks,
    };
  });
}

function extractSafeUpstreamDetail(error: unknown): { statusCode?: number; reason?: string } {
  const err = error as { statusCode?: number; status?: number; body?: string; message?: string };
  const statusCode = err?.statusCode ?? err?.status;
  let reason = '';
  if (typeof err?.body === 'string' && err.body.trim()) {
    try {
      const parsed = JSON.parse(err.body) as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      reason = parsed.error?.message || parsed.message || '';
    } catch {
      reason = err.body.slice(0, 220);
    }
  }
  if (!reason && typeof err?.message === 'string') {
    reason = err.message.slice(0, 220);
  }
  // Nunca devolver claves API ni tokens en mensajes de error
  reason = reason
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .trim();
  return { statusCode, reason };
}

function mapGeminiError(error: unknown): Error {
  const { statusCode, reason } = extractSafeUpstreamDetail(error);
  const raw = `${statusCode ?? ''} ${reason} ${error instanceof Error ? error.message : String(error)}`;

  if (
    statusCode === 401 ||
    statusCode === 403 ||
    raw.includes('401') ||
    raw.includes('UNAUTHENTICATED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('403')
  ) {
    const detail = reason ? ` Detalle: ${reason}` : '';
    return new Error(
      `No se pudo autenticar con Google Gemini (HTTP ${statusCode ?? '401/403'}). Verifica KIMI_GEMINI_API_KEY o GEMINI_API_KEY en Settings → Secrets.${detail}`,
    );
  }
  if (statusCode === 429 || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return new Error(
      'Límite de cuota alcanzado en Google Gemini. Revisa tu plan o clave en Settings → Secrets.',
    );
  }
  if (statusCode === 404 || raw.includes('NOT_FOUND') || raw.includes('404')) {
    return new Error('El modelo de Gemini configurado no está disponible en este momento.');
  }
  return new Error(`Error del proveedor Gemini: ${reason || (error instanceof Error ? error.message : String(error))}`);
}

function resolveThinkingLevel(modelName: string, requested?: ThinkingLevel): ThinkingLevel | undefined {
  const lower = modelName.toLowerCase();
  const isGemini4 = lower.includes('gemini-4');
  const isFlashLite = lower.includes('flash-lite');

  let level: ThinkingLevel = requested ?? (isFlashLite ? 'minimal' : 'low');
  // gemini-4-* no admite thinking_level='minimal'; degradar de forma segura a 'low'
  if (isGemini4 && level === 'minimal') {
    level = 'low';
  }
  return level;
}

export class GeminiProviderAdapter implements IAIProviderAdapter {
  readonly id = 'gemini' as const;
  readonly name = 'Google Gemini';

  isConfigured(): boolean {
    return Boolean(getEnv().geminiApiKey);
  }

  async complete(request: ProviderChatRequest): Promise<ProviderChatResult> {
    const start = Date.now();
    const ai = getClient();
    const modelName = request.model || 'gemini-helium';
    const promptText = request.messages.map((m) => m.content).join('\n');

    const thinkingLevel = resolveThinkingLevel(modelName, request.thinkingLevel);

    try {
      const interaction = await ai.interactions.create({
        model: modelName,
        input: buildInputPayload(request.messages) as never,
        system_instruction: request.systemInstruction,
        store: false,
        ...(thinkingLevel
          ? { generation_config: { thinking_level: thinkingLevel } as never }
          : {}),
      });

      const content = interaction.output_text ?? '';
      return {
        content,
        providerId: this.id,
        model: modelName,
        promptTokens: estimateTokens(promptText + (request.systemInstruction ?? '')),
        completionTokens: estimateTokens(content),
        latencyMs: Date.now() - start,
      };
    } catch (error) {
      throw mapGeminiError(error);
    }
  }

  async stream(
    request: ProviderChatRequest,
    onDelta: (textChunk: string) => void,
  ): Promise<ProviderChatResult> {
    const start = Date.now();
    const ai = getClient();
    const modelName = request.model || 'gemini-helium';
    const promptText = request.messages.map((m) => m.content).join('\n');
    let fullContent = '';

    const thinkingLevel = resolveThinkingLevel(modelName, request.thinkingLevel);

    try {
      const responseStream = await ai.interactions.create({
        model: modelName,
        input: buildInputPayload(request.messages) as never,
        system_instruction: request.systemInstruction,
        stream: true,
        store: false,
        ...(thinkingLevel
          ? { generation_config: { thinking_level: thinkingLevel } as never }
          : {}),
      });

      for await (const event of responseStream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          fullContent += event.delta.text;
          onDelta(event.delta.text);
        }
      }

      return {
        content: fullContent,
        providerId: this.id,
        model: modelName,
        promptTokens: estimateTokens(promptText + (request.systemInstruction ?? '')),
        completionTokens: estimateTokens(fullContent),
        latencyMs: Date.now() - start,
      };
    } catch (error) {
      throw mapGeminiError(error);
    }
  }
}
