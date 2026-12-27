export type ProviderId = 'gemini' | 'openai' | 'kimi' | (string & {});

export type AttachmentKind = 'image' | 'document' | 'audio' | 'video' | 'text';

export interface ChatAttachment {
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  data: string; // base64 for binary (image/document/audio/video), UTF-8 text or base64 for text
  sizeBytes?: number;
}

export interface UnifiedChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  attachments?: ChatAttachment[];
}

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface ProviderChatRequest {
  model: string;
  messages: UnifiedChatMessage[];
  systemInstruction?: string;
  thinkingLevel?: ThinkingLevel;
}

export interface ProviderChatResult {
  content: string;
  providerId: ProviderId;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export interface IAIProviderAdapter {
  readonly id: ProviderId;
  readonly name: string;
  isConfigured(): boolean;
  complete(request: ProviderChatRequest): Promise<ProviderChatResult>;
  stream(
    request: ProviderChatRequest,
    onDelta: (textChunk: string) => void,
  ): Promise<ProviderChatResult>;
}

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil((text || '').length / 4));
}
