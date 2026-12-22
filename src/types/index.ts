export type NavSection =
  | 'chat'
  | 'models'
  | 'api-overview'
  | 'api-keys'
  | 'documentation'
  | 'usage'
  | 'projects'
  | 'integrations'
  | 'settings';

export type ModelOrigin = 'kimitech' | 'external';

export type ModelStatus = 'available' | 'beta' | 'roadmap';

export type ModelCategory =
  | 'Razonamiento'
  | 'Conversación'
  | 'Código'
  | 'Multimodal'
  | 'Ligero';

export interface AIModel {
  id: string;
  apiId: string;
  name: string;
  origin: ModelOrigin;
  providerLabel: string;
  category: ModelCategory;
  description: string;
  capabilities: string[];
  contextWindow: string;
  latencyClass: string;
  status: ModelStatus;
  recommendedFor: string;
}

export type MessageRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: string;
  modelId?: string;
  isError?: boolean;
  demoMode?: boolean;
  tokensEstimate?: number;
}

export interface Conversation {
  id: string;
  title: string;
  modelId: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export type ApiPermission =
  | 'chat:write'
  | 'models:read'
  | 'usage:read'
  | 'projects:admin';

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  projectId: string;
  permissions: ApiPermission[];
  createdAt: string;
  lastUsedAt: string | null;
  status: 'active' | 'revoked';
}

export interface CreatedApiKeyResult {
  key: ApiKey;
  /** Solo disponible una única vez en el momento de creación. */
  secretOnce: string;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  environment: 'Producción' | 'Desarrollo' | 'Pruebas';
  defaultModelId: string;
  monthlyRequests: number;
  monthlyTokens: number;
  permissions: ApiPermission[];
  lastActivityAt: string;
  owner: string;
  status: 'active' | 'paused';
}

export interface DailyUsagePoint {
  date: string;
  requests: number;
  tokens: number;
  errors: number;
  avgLatencyMs: number;
}

export interface ModelUsageBreakdown {
  modelId: string;
  modelName: string;
  origin: ModelOrigin;
  requests: number;
  tokens: number;
  sharePercent: number;
}

export interface RequestLog {
  id: string;
  timestamp: string;
  projectId: string;
  projectName: string;
  modelApiId: string;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

export interface UsageSnapshot {
  range: '7d' | '30d' | '90d';
  totalRequests: number;
  totalTokens: number;
  avgLatencyMs: number;
  errorRatePercent: number;
  totalErrors: number;
  series: DailyUsagePoint[];
  byModel: ModelUsageBreakdown[];
  recentLogs: RequestLog[];
}

export interface Integration {
  id: string;
  name: string;
  category: 'Proveedor' | 'SDK' | 'Webhook' | 'Interno';
  description: string;
  connected: boolean;
  configurable: boolean;
  endpointOrPackage: string;
  lastSyncAt: string | null;
}

export interface ActiveSession {
  id: string;
  device: string;
  location: string;
  lastActive: string;
  current: boolean;
}

export interface UserSettings {
  displayName: string;
  email: string;
  organization: string;
  role: string;
  defaultModelId: string;
  responseStyle: 'equilibrado' | 'tecnico' | 'conciso';
  density: 'comoda' | 'compacta';
  sidebarCollapsedDefault: boolean;
  reducedMotion: boolean;
  twoFactorEnabled: boolean;
  simulateApiErrors: boolean;
  activeEnvironmentLabel: string;
}

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}
