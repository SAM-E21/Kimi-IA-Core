import { z } from 'zod';

export const chatAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(1).max(120),
  kind: z.enum(['image', 'document', 'audio', 'video', 'text']),
  data: z.string().min(1).max(10_000_000),
  sizeBytes: z.number().int().min(0).max(10_000_000).optional(),
});

export const chatMessageInputSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string().max(24000),
  attachments: z.array(chatAttachmentSchema).max(5).optional(),
});

export const thinkingLevelSchema = z.enum(['minimal', 'low', 'medium', 'high']);

export const publicChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  folderId: z.string().uuid().optional().nullable(),
  agentId: z.string().uuid().optional().nullable(),
  modelId: z.string().min(1).max(120).optional(),
  message: z.string().max(16000),
  attachments: z.array(chatAttachmentSchema).max(5).optional(),
  thinkingLevel: thinkingLevelSchema.optional(),
  stream: z.boolean().optional().default(true),
  regenerate: z.boolean().optional().default(false),
}).refine(
  (val) => val.message.trim().length > 0 || (val.attachments && val.attachments.length > 0),
  { message: 'Escribe un mensaje o adjunta al menos un archivo.' },
);

export const previewChatRequestSchema = z.object({
  messages: z.array(chatMessageInputSchema).min(1).max(30),
  modelId: z.string().min(1).max(120).optional(),
  thinkingLevel: thinkingLevelSchema.optional(),
  agentPersona: z
    .object({
      name: z.string().max(80).optional(),
      personality: z.string().max(500).optional(),
      customInstructions: z.string().max(4000).optional(),
      goal: z.string().max(500).optional(),
      communicationStyle: z.string().max(60).optional(),
    })
    .optional(),
  stream: z.boolean().optional().default(true),
});

export const agentCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(80),
  description: z.string().trim().max(400).optional().default(''),
  avatar: z.string().trim().min(1).max(8).optional().default('K'),
  personality: z.string().trim().max(500).optional().default(''),
  custom_instructions: z.string().trim().max(4000).optional().default(''),
  goal: z.string().trim().max(500).optional().default(''),
  communication_style: z
    .enum(['Equilibrado', 'Técnico', 'Conciso', 'Didáctico', 'Creativo'])
    .optional()
    .default('Equilibrado'),
  default_model_id: z.string().trim().max(120).optional().nullable(),
});

export const agentUpdateSchema = agentCreateSchema.partial();

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(80).optional(),
  preferred_model_id: z.string().trim().max(120).optional().nullable(),
  response_style: z.enum(['equilibrado', 'tecnico', 'conciso']).optional(),
  avatarText: z.string().trim().max(6).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  aboutUser: z.string().max(1200).optional(),
  customInstructions: z.string().max(2400).optional(),
  tone: z.enum(['natural', 'profesional', 'cercano', 'didactico']).optional(),
  responseLength: z.enum(['breve', 'media', 'detallada']).optional(),
  language: z.enum(['auto', 'es', 'en', 'pt']).optional(),
  useCustomPreferences: z.boolean().optional(),
});

export const projectCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'El slug solo puede contener minúsculas, números y guiones.'),
  description: z.string().trim().max(500).optional().default(''),
  environment: z.enum(['Producción', 'Desarrollo', 'Pruebas']).default('Desarrollo'),
  default_model_id: z.string().trim().max(120).optional().nullable(),
});

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  project_id: z.string().uuid(),
  permissions: z
    .array(z.enum(['chat:write', 'models:read', 'usage:read', 'projects:admin']))
    .min(1),
  rate_limit_per_min: z.number().int().min(1).max(10000).optional().default(60),
});

export const providerUpdateSchema = z.object({
  is_enabled: z.boolean().optional(),
  is_active_default: z.boolean().optional(),
});

export const modelUpdateSchema = z.object({
  is_enabled: z.boolean().optional(),
  is_public: z.boolean().optional(),
  is_default: z.boolean().optional(),
  task_type: z.enum(['general', 'reasoning', 'code', 'fast', 'multimodal']).optional(),
  provider_model_name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(['available', 'beta', 'roadmap', 'disabled']).optional(),
});

export const roleUpdateSchema = z.object({
  role: z.enum(['USER', 'API_USER', 'ADMIN']),
});

export const systemSettingUpdateSchema = z.object({
  key: z.enum([
    'active_provider',
    'default_model_id',
    'task_routing',
    'public_registration_enabled',
    'default_rate_limit_per_min',
    'inference_settings',
  ]),
  value: z.unknown(),
});

export const v1ChatCompletionsSchema = z.object({
  model: z.string().min(1).max(120).optional(),
  messages: z.array(chatMessageInputSchema).min(1).max(40),
  stream: z.boolean().optional().default(false),
});

export const v1AgentChatSchema = z.object({
  agent_id: z.string().uuid(),
  message: z.string().min(1).max(16000),
  conversation_id: z.string().uuid().optional().nullable(),
});

export const bootstrapAdminSchema = z.object({
  email: z.string().email(),
  bootstrapSecret: z.string().min(16),
});

export const adminMemoryCategorySchema = z.enum([
  'general',
  'preferencias',
  'proyectos',
  'decisiones',
  'contexto',
]);

export const adminMemoryScopeSchema = z.enum(['global', 'conversation']);

export const adminChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional().nullable(),
  modelId: z.string().min(1).max(120).optional(),
  message: z.string().max(24000),
  attachments: z.array(chatAttachmentSchema).max(5).optional(),
  thinkingLevel: thinkingLevelSchema.optional().default('low'),
  useGlobalMemory: z.boolean().optional().default(true),
  autoMemory: z.boolean().optional().default(true),
  regenerate: z.boolean().optional().default(false),
}).refine(
  (val) => val.message.trim().length > 0 || (val.attachments && val.attachments.length > 0),
  { message: 'Escribe un mensaje o adjunta al menos un archivo.' },
);

export const adminConversationUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  is_pinned: z.boolean().optional(),
  memory_summary: z.string().max(8000).optional(),
});

export const adminMemoryCreateSchema = z.object({
  scope: adminMemoryScopeSchema.default('global'),
  conversation_id: z.string().uuid().optional().nullable(),
  category: adminMemoryCategorySchema.default('general'),
  content: z.string().trim().min(1, 'El contenido de la memoria es obligatorio.').max(2000),
  is_pinned: z.boolean().optional().default(false),
}).refine(
  (val) => val.scope === 'global' || Boolean(val.conversation_id),
  { message: 'Una memoria por chat requiere conversation_id.' },
);

export const adminMemoryUpdateSchema = z.object({
  scope: adminMemoryScopeSchema.optional(),
  conversation_id: z.string().uuid().optional().nullable(),
  category: adminMemoryCategorySchema.optional(),
  content: z.string().trim().min(1).max(2000).optional(),
  is_pinned: z.boolean().optional(),
});

export const apiUserGrantUpdateSchema = z.object({
  enabled: z.boolean(),
  isSuspended: z.boolean().optional().default(false),
  maxKeys: z.number().int().min(1).max(50).optional().default(3),
  maxProjects: z.number().int().min(1).max(20).optional().default(2),
  maxRateLimitPerMin: z.number().int().min(1).max(1000).optional().default(30),
  dailyRequestLimit: z.number().int().min(0).max(1_000_000).optional().default(200),
  monthlyTokenLimit: z.number().int().min(0).max(500_000_000).optional().default(500_000),
  monthlyBudgetUsd: z.number().min(0).max(100_000).optional().default(5),
  allowedScopes: z
    .array(z.enum(['chat:write', 'models:read', 'usage:read']))
    .min(1)
    .optional()
    .default(['chat:write', 'models:read', 'usage:read']),
  allowedModels: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  notes: z.string().max(400).optional().default(''),
});

export const developerProjectCreateSchema = z.object({
  name: z.string().trim().min(2, 'El nombre es obligatorio.').max(80),
  description: z.string().trim().max(400).optional().default(''),
  environment: z.enum(['Producción', 'Desarrollo', 'Pruebas']).optional().default('Desarrollo'),
  default_model_id: z.string().trim().max(120).optional().nullable(),
});

export const developerApiKeyCreateSchema = z.object({
  name: z.string().trim().min(2, 'Asigna un nombre a la API Key.').max(100),
  project_id: z.string().uuid('Selecciona un proyecto válido.'),
  permissions: z
    .array(z.enum(['chat:write', 'models:read', 'usage:read']))
    .min(1, 'Selecciona al menos un permiso.'),
  rate_limit_per_min: z.number().int().min(1).max(1000).optional(),
});

// --- Carpetas / proyectos personales de usuario ---
export const userFolderCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio.').max(60),
  description: z.string().trim().max(300).optional().default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#E53935'),
  instructions: z.string().max(3000).optional().default(''),
  defaultModelId: z.string().trim().max(120).optional().nullable(),
});

export const userFolderUpdateSchema = userFolderCreateSchema.partial();

export const conversationUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  folderId: z.string().uuid().nullable().optional(),
});

export const messageEditSchema = z.object({
  content: z.string().trim().min(1, 'El mensaje no puede estar vacío.').max(16000),
});

// --- Contenido editable del sitio (CMS Admin) ---
const safeUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Solo se permiten URLs válidas con http:// o https://' },
  );

export const siteContentUpdateSchema = z.object({
  brand: z.object({
    name: z.string().trim().min(1).max(80),
    organization: z.string().trim().min(1).max(80),
    heroEyebrow: z.string().trim().max(120),
    heroTitle: z.string().trim().min(1).max(200),
    heroSubtitle: z.string().trim().max(600),
    mission: z.string().trim().max(1200),
    vision: z.string().trim().max(1200),
    aboutBody: z.string().trim().max(4000),
    contactEmail: z.string().trim().max(120),
    websiteLabel: z.string().trim().max(120),
    metrics: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          label: z.string().trim().min(1).max(80),
          value: z.string().trim().min(1).max(60),
          detail: z.string().trim().max(160),
        }),
      )
      .max(8),
    values: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          title: z.string().trim().min(1).max(100),
          description: z.string().trim().max(400),
        }),
      )
      .max(8),
  }),
  families: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(100),
        tagline: z.string().trim().max(200),
        description: z.string().trim().max(800),
        status: z.enum(['active', 'beta', 'roadmap']),
        strengths: z.array(z.string().trim().min(1).max(80)).max(8),
        recommendedFor: z.string().trim().max(240),
        contextWindow: z.string().trim().max(60),
      }),
    )
    .max(16),
  posts: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        slug: z.string().trim().min(1).max(120),
        title: z.string().trim().min(1).max(180),
        category: z.enum(['Avances', 'Blog', 'Novedades']),
        excerpt: z.string().trim().max(400),
        content: z.string().trim().max(16000),
        author: z.string().trim().max(80),
        publishedAt: z.string().trim().max(40),
        readTime: z.string().trim().max(30),
        featured: z.boolean(),
        published: z.boolean(),
        coverImage: safeUrlSchema.optional(),
      }),
    )
    .max(60),
  terms: z.object({
    title: z.string().trim().min(1).max(160),
    lastUpdated: z.string().trim().max(40),
    intro: z.string().trim().max(1000),
    sections: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          title: z.string().trim().min(1).max(140),
          body: z.string().trim().max(6000),
        }),
      )
      .max(24),
  }),
});

// --- Proveedores personalizados (Admin) ---
export const customProviderProtocolSchema = z.enum(['openai_compatible', 'gemini_compatible']);

export const customProviderDiscoverSchema = z.object({
  protocol: customProviderProtocolSchema.default('openai_compatible'),
  baseUrl: z.string().trim().url('Ingresa una URL base válida (https://...).').max(300),
  apiKey: z.string().trim().min(4, 'Ingresa una API Key válida.').max(500).optional(),
  providerId: z.string().trim().min(1).max(80).optional(),
});

export const customProviderCreateSchema = z.object({
  name: z.string().trim().min(2, 'El nombre es obligatorio.').max(80),
  protocol: customProviderProtocolSchema.default('openai_compatible'),
  baseUrl: z.string().trim().url('Ingresa una URL base válida (https://...).').max(300),
  apiKey: z.string().trim().min(4, 'La API Key es obligatoria.').max(500),
  description: z.string().trim().max(300).optional().default(''),
  isEnabled: z.boolean().optional().default(true),
  autoSync: z.boolean().optional().default(true),
});

export const customProviderUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  protocol: customProviderProtocolSchema.optional(),
  baseUrl: z.string().trim().url('Ingresa una URL base válida (https://...).').max(300).optional(),
  apiKey: z.string().trim().min(4).max(500).optional(),
  description: z.string().trim().max(300).optional(),
  isEnabled: z.boolean().optional(),
  autoSync: z.boolean().optional(),
});

