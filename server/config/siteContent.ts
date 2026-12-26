import { getSupabaseAdmin } from '../db/supabase.ts';

export interface SiteMetric {
  id: string;
  label: string;
  value: string;
  detail: string;
}

export interface SiteValue {
  id: string;
  title: string;
  description: string;
}

export interface AiFamilyItem {
  id: string;
  name: string;
  tagline: string;
  description: string;
  status: 'active' | 'beta' | 'roadmap';
  strengths: string[];
  recommendedFor: string;
  contextWindow: string;
}

export type BlogCategory = 'Avances' | 'Blog' | 'Novedades';

export interface BlogPostItem {
  id: string;
  slug: string;
  title: string;
  category: BlogCategory;
  excerpt: string;
  content: string;
  author: string;
  publishedAt: string;
  readTime: string;
  featured: boolean;
  published: boolean;
  coverImage?: string;
}

export interface LegalSectionItem {
  id: string;
  title: string;
  body: string;
}

export interface SiteContentData {
  brand: {
    name: string;
    organization: string;
    heroEyebrow: string;
    heroTitle: string;
    heroSubtitle: string;
    mission: string;
    vision: string;
    aboutBody: string;
    contactEmail: string;
    websiteLabel: string;
    metrics: SiteMetric[];
    values: SiteValue[];
  };
  families: AiFamilyItem[];
  posts: BlogPostItem[];
  terms: {
    title: string;
    lastUpdated: string;
    intro: string;
    sections: LegalSectionItem[];
  };
  updatedAt: string;
  updatedBy: string | null;
}

export const SITE_CONTENT_SETTINGS_KEY = 'site_content_v1';

export function getDefaultSiteContent(): SiteContentData {
  return {
    brand: {
      name: 'Kimi IA Core',
      organization: 'KimiTech',
      heroEyebrow: 'Plataforma de inteligencia artificial · KimiTech',
      heroTitle: 'Inteligencia diseñada para trabajar con claridad, velocidad y control.',
      heroSubtitle:
        'Un ecosistema unificado que combina conversación multimodal, agentes personalizados, organización por proyectos y APIs listas para producción bajo un mismo techo.',
      mission:
        'Acercar modelos de lenguaje y visión rápidos, fiables y fáciles de personalizar tanto para personas como para equipos técnicos, sin complejidad innecesaria.',
      vision:
        'Evolucionar hacia una infraestructura modular multi-modelo donde cada familia de IA se adapte de forma transparente a la tarea, el costo y la privacidad requerida.',
      aboutBody:
        'Kimi IA Core nace dentro de KimiTech con una idea directa: ofrecer una interfaz sobria, veloz y controlable. Por un lado, un espacio limpio para conversar, investigar, programar y organizar ideas en carpetas con instrucciones propias. Por otro, una capa técnica con APIs compatibles, control de cuotas, estimación de costos y herramientas de administración real.',
      contactEmail: 'contacto@kimitech.ai',
      websiteLabel: 'Kimi IA Core · KimiTech',
      metrics: [
        {
          id: 'm-streaming',
          label: 'Respuestas en tiempo real',
          value: 'SSE',
          detail: 'Streaming token a token con baja latencia',
        },
        {
          id: 'm-multimodal',
          label: 'Entrada multimodal',
          value: 'Texto · Imagen · PDF',
          detail: 'Análisis directo de archivos y capturas en el chat',
        },
        {
          id: 'm-apis',
          label: 'Compatibilidad API',
          value: '/v1/*',
          detail: 'Claves por proyecto con cuotas y presupuestos en USD',
        },
        {
          id: 'm-control',
          label: 'Privacidad y control',
          value: 'Por cuenta',
          detail: 'Preferencias, carpetas y datos aislados en servidor',
        },
      ],
      values: [
        {
          id: 'v-precision',
          title: '01. Precisión sin ruido',
          description:
            'Priorizamos respuestas directas, interfaces limpias y flujos pensados para completar tareas reales.',
        },
        {
          id: 'v-control',
          title: '02. Control total del usuario',
          description:
            'Cada cuenta define su estilo, sus preferencias, sus agentes y la organización de sus proyectos.',
        },
        {
          id: 'v-security',
          title: '03. Seguridad por diseño',
          description:
            'Roles verificados en servidor, claves cifradas mediante hash y vistas previas de HTML aisladas en entorno seguro.',
        },
      ],
    },
    families: [
      {
        id: 'fam-core-general',
        name: 'Familia Kimi Core General',
        tagline: 'Equilibrio entre calidad, razonamiento y versatilidad.',
        description:
          'Diseñada para conversación diaria, redacción técnica, análisis de documentos largos, lectura de imágenes y generación de interfaces web.',
        status: 'active',
        strengths: ['Multimodal (texto, imágenes, PDF)', 'Streaming fluido', 'Seguimiento de instrucciones'],
        recommendedFor: 'Trabajo diario, investigación, análisis y redacción.',
        contextWindow: '128K tokens',
      },
      {
        id: 'fam-core-fast',
        name: 'Familia Kimi Core Fast',
        tagline: 'Velocidad máxima para tareas ágiles y alto volumen.',
        description:
          'Optimizada para latencia mínima y menor costo por millón de tokens, ideal para respuestas rápidas, automatizaciones, clasificación y soporte.',
        status: 'active',
        strengths: ['Latencia ultrabaja', 'Costo reducido', 'Ideal para APIs de alto tráfico'],
        recommendedFor: 'Consultas breves, bots, resúmenes rápidos y extracción.',
        contextWindow: '64K tokens',
      },
      {
        id: 'fam-core-reasoning',
        name: 'Familia Kimi Reasoning & Code',
        tagline: 'Enfocada en arquitectura, matemáticas y código complejo.',
        description:
          'Pensada para depuración profunda, diseño de sistemas, generación de componentes HTML/React completos y planificación por pasos.',
        status: 'beta',
        strengths: ['Razonamiento estructurado', 'Revisión de código', 'Diseño de arquitectura'],
        recommendedFor: 'Ingeniería de software, pruebas y análisis técnico.',
        contextWindow: '128K tokens',
      },
      {
        id: 'fam-kimi-cluster',
        name: 'Familia Kimi Cluster (Próximamente)',
        tagline: 'Infraestructura propia planificada en nuestra hoja de ruta.',
        description:
          'Nodos dedicados de KimiTech orientados a cargas soberanas, enrutamiento inteligente y perfiles especializados sin fricción para el usuario.',
        status: 'roadmap',
        strengths: ['Enrutamiento automático', 'Integración transparente', 'Mayor autonomía'],
        recommendedFor: 'Despliegues avanzados y equipos con requisitos propios.',
        contextWindow: 'Por definir',
      },
    ],
    posts: [
      {
        id: 'post-workspace-folders',
        slug: 'carpetas-proyectos-y-vista-previa-html',
        title: 'Carpetas por proyecto, búsqueda en historial y vista previa HTML segura',
        category: 'Novedades',
        excerpt:
          'Organiza tus conversaciones en proyectos personales con instrucciones propias, busca en mensajes pasados, edita preguntas y previsualiza HTML al instante.',
        content: `Hemos actualizado la experiencia principal de **Kimi IA Core** con cuatro herramientas muy pedidas para el trabajo diario:

### 1. Carpetas y proyectos personales
Ahora cada usuario puede crear sus propias carpetas (independientes del panel administrativo) con nombre, color, modelo sugerido e **instrucciones personalizadas**. Todo chat dentro de una carpeta hereda ese contexto automáticamente.

### 2. Búsqueda real en el historial
Puedes filtrar tus conversaciones tanto por título como por el contenido exacto de mensajes anteriores, además de filtrar por carpeta.

### 3. Editar mensajes y regenerar
¿Quieres afinar una pregunta o corregir un dato? Edita cualquier mensaje tuyo y la conversación se regenerará limpiamente desde ese punto.

### 4. Vista previa de HTML en vivo
Cuando la IA entrega un bloque HTML o SVG, aparece el botón **Vista previa** para comprobar cómo se renderiza en escritorio, tablet o móvil dentro de un entorno aislado y seguro.`,
        author: 'Equipo KimiTech',
        publishedAt: '2026-12-26',
        readTime: '3 min',
        featured: true,
        published: true,
      },
      {
        id: 'post-api-portal',
        slug: 'portal-api-y-control-de-presupuesto',
        title: 'Nuevo Portal API con rol dedicado, cuotas y seguimiento de gastos en USD',
        category: 'Avances',
        excerpt:
          'El rol API_USER permite dar acceso controlado a desarrolladores para crear sus propias claves, proyectos y consultar su consumo estimado.',
        content: `Las integraciones técnicas ahora cuentan con un espacio separado y controlado:

- **Rol dedicado \`API_USER\`:** accede únicamente al portal de APIs sin ver herramientas administrativas.
- **Límites aplicados en servidor:** máximo de claves, proyectos, solicitudes por minuto, cuota diaria, tokens mensuales y presupuesto estimado en USD.
- **Transparencia de consumo:** gráficas por día y por modelo, desglose por clave y tabla de registros recientes con estimación de costo.`,
        author: 'Ingeniería Kimi IA Core',
        publishedAt: '2026-12-22',
        readTime: '2 min',
        featured: false,
        published: true,
      },
      {
        id: 'post-architecture-speed',
        slug: 'optimizacion-de-latencia-y-memoria',
        title: 'Cómo redujimos la latencia en respuestas manteniendo contexto amplio',
        category: 'Blog',
        excerpt:
          'Ajustes de niveles de pensamiento, consultas paralelas y ventanas de contexto más limpias para ofrecer streaming ágil.',
        content: `Una buena experiencia de chat depende tanto de la calidad como del tiempo hasta el primer token.

En nuestras últimas mejoras:
1. Ajustamos el nivel de pensamiento por defecto según el tipo de modelo (\`minimal\` para modelos ligeros y \`low\` para uso general).
2. Paralelizamos la lectura del historial reciente con el registro del mensaje del usuario.
3. Añadimos **preferencias personalizadas por cuenta** para que no tengas que repetir cómo quieres que la IA te responda en cada conversación.`,
        author: 'Investigación KimiTech',
        publishedAt: '2026-12-18',
        readTime: '4 min',
        featured: false,
        published: true,
      },
    ],
    terms: {
      title: 'Términos, condiciones y privacidad',
      lastUpdated: '2026-12-26',
      intro:
        'Al utilizar Kimi IA Core (operado por KimiTech), aceptas las siguientes condiciones orientadas a proteger la seguridad, privacidad y estabilidad del servicio.',
      sections: [
        {
          id: 'term-use',
          title: '1. Uso del servicio',
          body: 'Kimi IA Core ofrece herramientas de conversación, agentes personalizados, organización de proyectos e integración mediante APIs. Te comprometes a utilizar la plataforma de forma lícita y sin intentar eludir controles de acceso, límites de velocidad o medidas de seguridad.',
        },
        {
          id: 'term-ai',
          title: '2. Contenido generado por IA',
          body: 'Las respuestas se generan mediante modelos de inteligencia artificial y pueden contener imprecisiones. Revisa y valida cualquier código, cifra, texto legal o recomendación antes de usarlo en entornos críticos.',
        },
        {
          id: 'term-privacy',
          title: '3. Privacidad y datos de tu cuenta',
          body: 'Tu historial, carpetas, agentes y preferencias se asocian estrictamente a tu cuenta. No compartas contraseñas ni claves API en chats públicos. Las claves API se almacenan únicamente como hash criptográfico y pueden revocarse en cualquier momento.',
        },
        {
          id: 'term-apis',
          title: '4. Uso de APIs y límites',
          body: 'El acceso a los endpoints `/v1/*` requiere autorización activa y está sujeto a las cuotas, modelos permitidos y presupuestos definidos para cada cuenta. El uso abusivo o automatizado fuera de esos límites puede resultar en la suspensión temporal de la clave.',
        },
        {
          id: 'term-updates',
          title: '5. Actualizaciones y contacto',
          body: 'Estos términos pueden actualizarse conforme evolucionen las funciones de la plataforma. Para consultas relacionadas con tu cuenta, datos o integraciones, contáctanos a través del correo oficial publicado en la sección Sobre nosotros.',
        },
      ],
    },
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  };
}

export async function loadSiteContent(): Promise<SiteContentData> {
  const defaults = getDefaultSiteContent();
  const supabase = getSupabaseAdmin();
  if (!supabase) return defaults;

  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', SITE_CONTENT_SETTINGS_KEY)
    .maybeSingle();

  if (!data?.value || typeof data.value !== 'object' || Array.isArray(data.value)) {
    return defaults;
  }

  const stored = data.value as Partial<SiteContentData>;
  return {
    brand: {
      ...defaults.brand,
      ...(stored.brand ?? {}),
      metrics: Array.isArray(stored.brand?.metrics) ? stored.brand.metrics : defaults.brand.metrics,
      values: Array.isArray(stored.brand?.values) ? stored.brand.values : defaults.brand.values,
    },
    families: Array.isArray(stored.families) ? stored.families : defaults.families,
    posts: Array.isArray(stored.posts) ? stored.posts : defaults.posts,
    terms: {
      ...defaults.terms,
      ...(stored.terms ?? {}),
      sections: Array.isArray(stored.terms?.sections)
        ? stored.terms.sections
        : defaults.terms.sections,
    },
    updatedAt: typeof stored.updatedAt === 'string' ? stored.updatedAt : defaults.updatedAt,
    updatedBy: stored.updatedBy ?? null,
  };
}

export async function saveSiteContent(
  next: Omit<SiteContentData, 'updatedAt' | 'updatedBy'>,
  actorUserId: string,
): Promise<SiteContentData> {
  const supabase = getSupabaseAdmin()!;
  const payload: SiteContentData = {
    ...next,
    updatedAt: new Date().toISOString(),
    updatedBy: actorUserId,
  };

  const { error } = await supabase.from('system_settings').upsert({
    key: SITE_CONTENT_SETTINGS_KEY,
    value: payload,
    description: 'Contenido editable del sitio público (Sobre nosotros, familias, blog y términos).',
    updated_by: actorUserId,
    updated_at: payload.updatedAt,
  });

  if (error) throw error;
  return payload;
}
