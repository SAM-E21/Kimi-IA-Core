import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { getSupabaseAdmin } from '../db/supabase.ts';

export type CustomProviderProtocol = 'openai_compatible' | 'gemini_compatible';

export interface EncryptedSecret {
  iv: string;
  tag: string;
  data: string;
}

export interface CustomDetectedModel {
  /** Logical ID used internally and in selectors (unique across catalog). */
  id: string;
  /** Public API alias (e.g., `groq/llama-3.3-70b-versatile`). */
  api_id: string;
  /** Custom provider ID (e.g., `custom_groq`). */
  provider_id: string;
  /** Real model ID expected by the upstream provider. */
  provider_model_name: string;
  /** Display name in UI. */
  name: string;
  category: string;
  description: string;
  context_window: string;
  task_type: 'general' | 'reasoning' | 'code' | 'fast' | 'multimodal';
  supports_images: boolean;
  supports_files: boolean;
  is_enabled: boolean;
  is_public: boolean;
  is_default: boolean;
  status: 'available' | 'beta' | 'disabled';
  capabilities: string[];
  detected_at: string;
}

export interface CustomProviderRecord {
  id: string;
  name: string;
  slug: string;
  protocol: CustomProviderProtocol;
  baseUrl: string;
  description: string;
  encryptedApiKey: EncryptedSecret;
  apiKeyMasked: string;
  isEnabled: boolean;
  autoSyncOnSave: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  detectedModels: CustomDetectedModel[];
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
}

export interface PublicCustomProviderDTO {
  id: string;
  name: string;
  slug: string;
  protocol: CustomProviderProtocol;
  baseUrl: string;
  description: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  isEnabled: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  detectedCount: number;
  enabledCount: number;
  publicCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCustomModelRow {
  id: string;
  api_id: string;
  provider_id: string;
  provider_name: string;
  provider_model_name: string;
  name: string;
  origin: 'external';
  is_custom: true;
  protocol: CustomProviderProtocol;
  category: string;
  description: string;
  task_type: 'general' | 'reasoning' | 'code' | 'fast' | 'multimodal';
  capabilities: string[];
  context_window: string;
  supports_images: boolean;
  supports_files: boolean;
  is_enabled: boolean;
  is_public: boolean;
  is_default: boolean;
  status: string;
}

interface CustomProvidersStorePayload {
  providers: CustomProviderRecord[];
  updatedAt: string;
}

export const CUSTOM_PROVIDERS_SETTINGS_KEY = 'custom_providers_v1';

// Clave efímera de respaldo solo si no existe ninguna variable de entorno de servidor.
let ephemeralFallbackKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const seed =
    process.env.PROVIDER_SECRET_KEY ||
    process.env.API_KEY_PEPPER ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    '';
  if (seed.trim().length > 0) {
    return createHash('sha256').update(`kimi-provider-v1:${seed.trim()}`).digest();
  }
  if (!ephemeralFallbackKey) {
    ephemeralFallbackKey = randomBytes(32);
  }
  return ephemeralFallbackKey;
}

export function encryptProviderSecret(plaintext: string): EncryptedSecret {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptProviderSecret(secret: EncryptedSecret): string {
  const key = getEncryptionKey();
  const iv = Buffer.from(secret.iv, 'base64');
  const tag = Buffer.from(secret.tag, 'base64');
  const data = Buffer.from(secret.data, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 6) return '••••••';
  const last = trimmed.slice(-4);
  const prefixMatch = trimmed.match(/^([a-zA-Z0-9]{2,5}[_-])/);
  if (prefixMatch) {
    return `${prefixMatch[1]}••••${last}`;
  }
  return `••••${last}`;
}

export function redactSecret(message: string, secret?: string | null): string {
  let out = message;
  if (secret && secret.trim().length >= 6) {
    const escaped = secret.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'g'), '[REDACTED]');
  }
  // Redacta también patrones Bearer/API keys si un proveedor los reflejase
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._\-+/=]{12,}/gi, '$1[REDACTED]');
  return out.slice(0, 260);
}

export function slugifyProvider(input: string): string {
  const clean = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || 'provider';
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  return trimmed;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // Unspecified, private, loopback
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (lower.startsWith('ff')) return true; // Multicast
  // IPv4-mapped IPv6 (::ffff:127.0.0.1 o ::ffff:7f00:1)
  if (lower.startsWith('::ffff:')) {
    const rest = lower.slice(7);
    if (isIP(rest) === 4) {
      return isBlockedIpv4(rest);
    }
    const hexParts = rest.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isBlockedIpv4(ipv4);
      }
    }
    return true;
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind === 6) return isBlockedIpv6(ip);
  return true;
}

/**
 * Validación estricta para impedir conexiones hacia redes internas, localhost o metadatos de nube.
 */
export async function assertSafeProviderBaseUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeBaseUrl(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('La URL base del proveedor no es válida.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Por seguridad, la URL base del proveedor debe usar https://.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('La URL base no debe incluir usuario ni contraseña.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('El destino especificado no está permitido.');
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw new Error('No se permiten direcciones IP privadas o locales.');
    }
    return normalized;
  }

  try {
    const resolved = await lookup(hostname, { all: true, verbatim: true });
    if (!resolved || resolved.length === 0) {
      throw new Error('No se pudo resolver el dominio del proveedor.');
    }
    for (const entry of resolved) {
      if (isBlockedIp(entry.address)) {
        throw new Error('El dominio del proveedor resuelve a una red no permitida.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('no permitida')) {
      throw err;
    }
    throw new Error('No se pudo verificar el dominio del proveedor.');
  }

  return normalized;
}

function formatContextWindow(tokens?: number | null): string {
  if (!tokens || !Number.isFinite(tokens) || tokens <= 0) return 'Estándar';
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`;
  }
  return `${tokens}`;
}

function inferModelMeta(
  rawId: string,
  displayName?: string | null,
  contextLength?: number | null,
  protocol?: CustomProviderProtocol,
): Pick<
  CustomDetectedModel,
  'name' | 'category' | 'task_type' | 'supports_images' | 'supports_files' | 'context_window' | 'capabilities'
> {
  const lower = rawId.toLowerCase();
  const pretty =
    (displayName && displayName.trim()) ||
    rawId
      .split('/')
      .pop()!
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

  const supportsImages =
    protocol === 'gemini_compatible' ||
    /vision|vl|multimodal|gpt-4o|gpt-4\.1|claude-3|claude-4|gemini|pixtral|llava|qwen.*vl|llama-3\.2-.*vision|llama-4/i.test(
      lower,
    );
  const supportsFiles = protocol === 'gemini_compatible' && !/embed|tts|whisper|imagen/i.test(lower);

  let taskType: CustomDetectedModel['task_type'] = 'general';
  let category = 'Conversación';
  if (/coder|code|codestral|deepseek-coder|starcoder/i.test(lower)) {
    taskType = 'code';
    category = 'Código';
  } else if (/reason|r1|o1|o3|o4|thinking|qwq/i.test(lower)) {
    taskType = 'reasoning';
    category = 'Razonamiento';
  } else if (/mini|flash|instant|fast|8b|7b|3b|nano|small|haiku|lite/i.test(lower)) {
    taskType = 'fast';
    category = 'Ligero';
  } else if (supportsImages) {
    taskType = 'multimodal';
    category = 'Multimodal';
  }

  const capabilities = ['Streaming SSE', 'Markdown'];
  if (supportsImages) capabilities.push('Imágenes');
  if (supportsFiles) capabilities.push('Archivos PDF/texto');
  if (taskType === 'code') capabilities.push('Código');
  if (taskType === 'reasoning') capabilities.push('Razonamiento');

  return {
    name: pretty.slice(0, 80),
    category,
    task_type: taskType,
    supports_images: supportsImages,
    supports_files: supportsFiles,
    context_window: formatContextWindow(contextLength),
    capabilities,
  };
}

function buildSafeModelId(providerSlug: string, rawModelId: string): string {
  const normalizedModel = rawModelId
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 68);
  const candidate = `cp:${providerSlug}:${normalizedModel || 'model'}`;
  if (candidate.length <= 116) return candidate;
  const hash = createHash('sha1').update(`${providerSlug}:${rawModelId}`).digest('hex').slice(0, 8);
  return `${candidate.slice(0, 107)}-${hash}`;
}

function shouldSkipNonChatModel(rawId: string, supportedMethods?: string[]): boolean {
  const lower = rawId.toLowerCase();
  if (
    /whisper|tts-|dall-e|imagen|embed|bge-|rerank|moderation|guard|transcribe|text-embedding|aqa/i.test(
      lower,
    )
  ) {
    return true;
  }
  if (supportedMethods && supportedMethods.length > 0) {
    return !supportedMethods.some((m) => m === 'generateContent' || m === 'streamGenerateContent');
  }
  return false;
}

export interface DiscoveredModelPreview {
  provider_model_name: string;
  name: string;
  category: string;
  task_type: 'general' | 'reasoning' | 'code' | 'fast' | 'multimodal';
  context_window: string;
  supports_images: boolean;
  supports_files: boolean;
  capabilities: string[];
}

/**
 * Conecta con el proveedor externo y detecta automáticamente sus modelos disponibles.
 */
export async function discoverProviderModels(
  protocol: CustomProviderProtocol,
  rawBaseUrl: string,
  apiKey: string,
): Promise<{ safeBaseUrl: string; models: DiscoveredModelPreview[] }> {
  const safeBaseUrl = await assertSafeProviderBaseUrl(rawBaseUrl);
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Debes indicar la API Key del proveedor.');
  }

  const endpoint = `${safeBaseUrl}/models`;
  const headers: Record<string, string> =
    protocol === 'gemini_compatible'
      ? {
          'x-goog-api-key': cleanKey,
          Accept: 'application/json',
        }
      : {
          Authorization: `Bearer ${cleanKey}`,
          Accept: 'application/json',
        };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Error de red.';
    throw new Error(
      `No se pudo conectar con ${endpoint}. ${redactSecret(rawMsg, cleanKey)}`,
    );
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(
      `El proveedor respondió HTTP ${response.status} al consultar modelos. ${redactSecret(bodyText, cleanKey)}`,
    );
  }

  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json || typeof json !== 'object') {
    throw new Error('El proveedor no devolvió un JSON válido en /models.');
  }

  const detected: DiscoveredModelPreview[] = [];
  const seen = new Set<string>();

  if (protocol === 'gemini_compatible') {
    const list = Array.isArray(json.models) ? json.models : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawName = typeof obj.name === 'string' ? obj.name.replace(/^models\//, '').trim() : '';
      if (!rawName || seen.has(rawName)) continue;
      const methods = Array.isArray(obj.supportedGenerationMethods)
        ? obj.supportedGenerationMethods.filter((m): m is string => typeof m === 'string')
        : [];
      if (shouldSkipNonChatModel(rawName, methods)) continue;
      seen.add(rawName);
      const displayName = typeof obj.displayName === 'string' ? obj.displayName : null;
      const ctx = typeof obj.inputTokenLimit === 'number' ? obj.inputTokenLimit : null;
      const meta = inferModelMeta(rawName, displayName, ctx, protocol);
      detected.push({
        provider_model_name: rawName,
        ...meta,
      });
    }
  } else {
    const rawList = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawId =
        typeof obj.id === 'string'
          ? obj.id.trim()
          : typeof obj.name === 'string'
            ? obj.name.trim()
            : '';
      if (!rawId || seen.has(rawId)) continue;
      if (shouldSkipNonChatModel(rawId)) continue;
      seen.add(rawId);
      const displayName =
        typeof obj.name === 'string' && obj.name !== rawId ? obj.name : null;
      const ctx =
        typeof obj.context_length === 'number'
          ? obj.context_length
          : typeof obj.context_window === 'number'
            ? obj.context_window
            : typeof obj.max_context_length === 'number'
              ? obj.max_context_length
              : null;
      const meta = inferModelMeta(rawId, displayName, ctx, protocol);
      detected.push({
        provider_model_name: rawId,
        ...meta,
      });
    }
  }

  detected.sort((a, b) => a.provider_model_name.localeCompare(b.provider_model_name));
  return { safeBaseUrl, models: detected.slice(0, 300) };
}

export function mergeDetectedModels(
  provider: Pick<CustomProviderRecord, 'id' | 'slug' | 'name' | 'protocol'>,
  existing: CustomDetectedModel[],
  discovered: DiscoveredModelPreview[],
): CustomDetectedModel[] {
  const existingMap = new Map(existing.map((m) => [m.provider_model_name, m]));
  const now = new Date().toISOString();

  // Si es una sincronización inicial pequeña (<= 15 modelos), habilitamos todos;
  // si un agregador (ej. OpenRouter) devuelve cientos, dejamos los primeros 8 habilitados para no saturar el chat.
  const autoEnableAll = existing.length === 0 && discovered.length <= 15;

  return discovered.map((item, idx) => {
    const prev = existingMap.get(item.provider_model_name);
    if (prev) {
      return {
        ...prev,
        context_window: item.context_window || prev.context_window,
        supports_images: item.supports_images,
        supports_files: item.supports_files,
        capabilities: item.capabilities,
        detected_at: now,
      };
    }

    const defaultEnabled = existing.length === 0 ? (autoEnableAll ? true : idx < 8) : false;
    return {
      id: buildSafeModelId(provider.slug, item.provider_model_name),
      api_id: `${provider.slug}/${item.provider_model_name}`.slice(0, 118),
      provider_id: provider.id,
      provider_model_name: item.provider_model_name,
      name: item.name,
      category: item.category,
      description: `Modelo detectado automáticamente en ${provider.name}.`,
      context_window: item.context_window,
      task_type: item.task_type,
      supports_images: item.supports_images,
      supports_files: item.supports_files,
      is_enabled: defaultEnabled,
      is_public: false,
      is_default: false,
      status: 'available',
      capabilities: item.capabilities,
      detected_at: now,
    };
  });
}

// Caché ligero en memoria y cola secuencial para evitar pérdidas al editar varios modelos a la vez
let cachedStore: { data: CustomProvidersStorePayload; loadedAt: number } | null = null;
const CACHE_TTL_MS = 5_000;
let writeQueue: Promise<void> = Promise.resolve();

export async function withCustomProvidersLock<T>(task: () => Promise<T>): Promise<T> {
  const prev = writeQueue;
  let release!: () => void;
  writeQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await task();
  } finally {
    release();
  }
}

export async function loadCustomProvidersStore(forceRefresh = false): Promise<CustomProvidersStorePayload> {
  if (!forceRefresh && cachedStore && Date.now() - cachedStore.loadedAt < CACHE_TTL_MS) {
    return cachedStore.data;
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { providers: [], updatedAt: new Date(0).toISOString() };
  }

  const { data, error } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', CUSTOM_PROVIDERS_SETTINGS_KEY)
    .maybeSingle();

  if (error || !data || !data.value || typeof data.value !== 'object') {
    const empty: CustomProvidersStorePayload = { providers: [], updatedAt: new Date(0).toISOString() };
    cachedStore = { data: empty, loadedAt: Date.now() };
    return empty;
  }

  const raw = data.value as Partial<CustomProvidersStorePayload>;
  const payload: CustomProvidersStorePayload = {
    providers: Array.isArray(raw.providers) ? raw.providers : [],
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
  cachedStore = { data: payload, loadedAt: Date.now() };
  return payload;
}

export async function saveCustomProvidersStore(
  providers: CustomProviderRecord[],
  updatedBy?: string | null,
): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error('Supabase no está configurado en el servidor.');
  }

  const payload: CustomProvidersStorePayload = {
    providers,
    updatedAt: new Date().toISOString(),
  };

  const { error } = await supabase.from('system_settings').upsert(
    {
      key: CUSTOM_PROVIDERS_SETTINGS_KEY,
      value: payload,
      description: 'Proveedores personalizados con claves cifradas y modelos autodetectados',
      updated_by: updatedBy ?? null,
      updated_at: payload.updatedAt,
    },
    { onConflict: 'key' },
  );

  if (error) {
    throw new Error(`No se pudieron guardar los proveedores personalizados: ${error.message}`);
  }

  cachedStore = { data: payload, loadedAt: Date.now() };
}

export function sanitizeProviderForAdmin(p: CustomProviderRecord): PublicCustomProviderDTO {
  const detected = p.detectedModels ?? [];
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    protocol: p.protocol,
    baseUrl: p.baseUrl,
    description: p.description,
    apiKeyMasked: p.apiKeyMasked,
    hasApiKey: Boolean(p.encryptedApiKey?.data),
    isEnabled: p.isEnabled,
    lastSyncAt: p.lastSyncAt,
    lastError: p.lastError,
    detectedCount: detected.length,
    enabledCount: detected.filter((m) => m.is_enabled).length,
    publicCount: detected.filter((m) => m.is_enabled && m.is_public).length,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export async function listAdminCustomProviders(): Promise<PublicCustomProviderDTO[]> {
  const store = await loadCustomProvidersStore();
  return store.providers.map(sanitizeProviderForAdmin);
}

export async function listAdminCustomModels(): Promise<AdminCustomModelRow[]> {
  const store = await loadCustomProvidersStore();
  const rows: AdminCustomModelRow[] = [];
  for (const p of store.providers) {
    for (const m of p.detectedModels ?? []) {
      rows.push({
        id: m.id,
        api_id: m.api_id,
        provider_id: p.id,
        provider_name: p.name,
        provider_model_name: m.provider_model_name,
        name: m.name,
        origin: 'external',
        is_custom: true,
        protocol: p.protocol,
        category: m.category,
        description: m.description,
        task_type: m.task_type,
        capabilities: m.capabilities,
        context_window: m.context_window,
        supports_images: m.supports_images,
        supports_files: m.supports_files,
        is_enabled: m.is_enabled && p.isEnabled,
        is_public: m.is_public,
        is_default: m.is_default,
        status: p.isEnabled ? m.status : 'disabled',
      });
    }
  }
  return rows;
}

export async function listEnabledCustomModels(onlyPublic: boolean): Promise<AdminCustomModelRow[]> {
  const store = await loadCustomProvidersStore();
  const rows: AdminCustomModelRow[] = [];
  for (const p of store.providers) {
    if (!p.isEnabled) continue;
    for (const m of p.detectedModels ?? []) {
      if (!m.is_enabled) continue;
      if (onlyPublic && !m.is_public) continue;
      rows.push({
        id: m.id,
        api_id: m.api_id,
        provider_id: p.id,
        provider_name: p.name,
        provider_model_name: m.provider_model_name,
        name: m.name,
        origin: 'external',
        is_custom: true,
        protocol: p.protocol,
        category: m.category,
        description: m.description,
        task_type: m.task_type,
        capabilities: m.capabilities,
        context_window: m.context_window,
        supports_images: m.supports_images,
        supports_files: m.supports_files,
        is_enabled: m.is_enabled,
        is_public: m.is_public,
        is_default: m.is_default,
        status: m.status,
      });
    }
  }
  return rows;
}

export async function findCustomModelRoute(requestedModelId?: string | null): Promise<{
  provider: CustomProviderRecord;
  model: CustomDetectedModel;
  apiKey: string;
} | null> {
  const store = await loadCustomProvidersStore();
  if (store.providers.length === 0) return null;

  if (requestedModelId) {
    for (const p of store.providers) {
      if (!p.isEnabled) continue;
      const match = (p.detectedModels ?? []).find(
        (m) =>
          m.is_enabled &&
          (m.id === requestedModelId ||
            m.api_id === requestedModelId ||
            m.provider_model_name === requestedModelId),
      );
      if (match) {
        return {
          provider: p,
          model: match,
          apiKey: decryptProviderSecret(p.encryptedApiKey),
        };
      }
    }
    return null;
  }

  // Si no se pidió un modelo específico, revisa si algún modelo personalizado es el predeterminado global.
  for (const p of store.providers) {
    if (!p.isEnabled) continue;
    const def = (p.detectedModels ?? []).find((m) => m.is_enabled && m.is_default);
    if (def) {
      return {
        provider: p,
        model: def,
        apiKey: decryptProviderSecret(p.encryptedApiKey),
      };
    }
  }

  return null;
}

export async function clearCustomDefaultModel(updatedBy?: string | null): Promise<void> {
  return withCustomProvidersLock(async () => {
    const store = await loadCustomProvidersStore(true);
    let changed = false;
    for (const p of store.providers) {
      for (const m of p.detectedModels ?? []) {
        if (m.is_default) {
          m.is_default = false;
          changed = true;
        }
      }
    }
    if (changed) {
      await saveCustomProvidersStore(store.providers, updatedBy);
    }
  });
}

export async function updateCustomModelEntry(
  modelId: string,
  patch: Partial<{
    is_enabled: boolean;
    is_public: boolean;
    is_default: boolean;
    task_type: 'general' | 'reasoning' | 'code' | 'fast' | 'multimodal';
    provider_model_name: string;
    status: 'available' | 'beta' | 'roadmap' | 'disabled';
  }>,
  updatedBy?: string | null,
): Promise<AdminCustomModelRow | null> {
  return withCustomProvidersLock(async () => {
    const store = await loadCustomProvidersStore(true);
    let foundProvider: CustomProviderRecord | null = null;
    let foundModel: CustomDetectedModel | null = null;

    for (const p of store.providers) {
      const match = (p.detectedModels ?? []).find((m) => m.id === modelId);
      if (match) {
        foundProvider = p;
        foundModel = match;
        break;
      }
    }

    if (!foundProvider || !foundModel) return null;

    if (patch.is_default) {
      for (const p of store.providers) {
        for (const m of p.detectedModels ?? []) {
          m.is_default = false;
        }
      }
      foundModel.is_default = true;
      foundModel.is_enabled = true;
    } else if (patch.is_default === false) {
      foundModel.is_default = false;
    }

    if (typeof patch.is_enabled === 'boolean') foundModel.is_enabled = patch.is_enabled;
    if (typeof patch.is_public === 'boolean') foundModel.is_public = patch.is_public;
    if (patch.task_type) foundModel.task_type = patch.task_type;
    if (patch.provider_model_name) foundModel.provider_model_name = patch.provider_model_name;
    if (patch.status) {
      foundModel.status = patch.status === 'roadmap' ? 'beta' : patch.status;
    }

    foundProvider.updatedAt = new Date().toISOString();
    await saveCustomProvidersStore(store.providers, updatedBy);

    return {
      id: foundModel.id,
      api_id: foundModel.api_id,
      provider_id: foundProvider.id,
      provider_name: foundProvider.name,
      provider_model_name: foundModel.provider_model_name,
      name: foundModel.name,
      origin: 'external',
      is_custom: true,
      protocol: foundProvider.protocol,
      category: foundModel.category,
      description: foundModel.description,
      task_type: foundModel.task_type,
      capabilities: foundModel.capabilities,
      context_window: foundModel.context_window,
      supports_images: foundModel.supports_images,
      supports_files: foundModel.supports_files,
      is_enabled: foundModel.is_enabled,
      is_public: foundModel.is_public,
      is_default: foundModel.is_default,
      status: foundModel.status,
    };
  });
}
