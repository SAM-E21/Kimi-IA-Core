export interface PublicConfig {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  services: {
    supabaseConfigured: boolean;
    aiProviderConfigured: boolean;
    geminiConfigured: boolean;
  };
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'request_failed') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new ApiClientError(
      'El backend API no está conectado en este dominio (se recibió HTML en lugar de JSON).',
      response.ok ? 502 : response.status,
      'invalid_api_response',
    );
  }

  const payload = (await response.json().catch(() => ({}))) as T & ApiErrorPayload;

  if (!response.ok) {
    throw new ApiClientError(
      payload?.error?.message ?? `Error HTTP ${response.status}`,
      response.status,
      payload?.error?.code ?? 'http_error',
    );
  }

  return payload;
}

export interface StreamCallbacks {
  onMeta?: (meta: {
    conversationId?: string;
    modelId?: string;
    historyMessagesUsed?: number;
    globalMemoriesUsed?: number;
    chatMemoriesUsed?: number;
    hasSummary?: boolean;
  }) => void;
  onDelta: (text: string) => void;
  onDone?: (info: { conversationId?: string; tokensEstimate?: number; latencyMs?: number }) => void;
  onMemorySaved?: (payload: { memories: Array<Record<string, unknown>> }) => void;
  onError?: (message: string) => void;
}

export async function streamSsePost(
  path: string,
  body: unknown,
  token: string | null,
  callbacks: StreamCallbacks,
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as ApiErrorPayload;
    throw new ApiClientError(
      errPayload?.error?.message ?? `Error HTTP ${response.status}`,
      response.status,
      errPayload?.error?.code ?? 'stream_error',
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) {
    throw new ApiClientError(
      'El backend API no está conectado en este dominio (se recibió HTML en lugar del flujo SSE).',
      502,
      'invalid_stream_response',
    );
  }

  if (!response.body) {
    throw new ApiClientError('El servidor no devolvió flujo de respuesta.', 500, 'no_body');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    let dataLine = '';
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLine += line.slice(5).trim();
      }
    }
    if (!dataLine) return;

    try {
      const parsed = JSON.parse(dataLine) as Record<string, unknown>;
      if (eventName === 'meta') {
        callbacks.onMeta?.(parsed as { conversationId?: string; modelId?: string });
      } else if (eventName === 'delta' && typeof parsed.text === 'string') {
        callbacks.onDelta(parsed.text);
      } else if (eventName === 'done') {
        callbacks.onDone?.(
          parsed as { conversationId?: string; tokensEstimate?: number; latencyMs?: number },
        );
      } else if (eventName === 'memory_saved' && Array.isArray(parsed.memories)) {
        callbacks.onMemorySaved?.({
          memories: parsed.memories as Array<Record<string, unknown>>,
        });
      } else if (eventName === 'error' && typeof parsed.message === 'string') {
        callbacks.onError?.(parsed.message);
      }
    } catch {
      // Ignora bloques malformados
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      processBlock(block);
    }
  }
  if (buffer.trim()) {
    processBlock(buffer);
  }
}
