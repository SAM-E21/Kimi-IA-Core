import { ArrowRight, Mail, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/client';
import heroImage from '../../assets/images/kimi_info_hero_1798302437134.jpg';
import modelsImage from '../../assets/images/kimi_models_architecture_1798302438431.jpg';
import journalImage from '../../assets/images/kimi_research_journal_1798302438142.jpg';
import { Button } from '../../components/ui/Button';
import { MarkdownContent } from '../../components/ui/MarkdownContent';
import type { PublicModelItem } from './PublicChatPage';

export type InfoTab = 'about' | 'models' | 'blog' | 'terms';

export interface SiteContentResponse {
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
    metrics: Array<{ id: string; label: string; value: string; detail: string }>;
    values: Array<{ id: string; title: string; description: string }>;
  };
  families: Array<{
    id: string;
    name: string;
    tagline: string;
    description: string;
    status: 'active' | 'beta' | 'roadmap';
    strengths: string[];
    recommendedFor: string;
    contextWindow: string;
  }>;
  posts: Array<{
    id: string;
    slug: string;
    title: string;
    category: 'Avances' | 'Blog' | 'Novedades';
    excerpt: string;
    content: string;
    author: string;
    publishedAt: string;
    readTime: string;
    featured: boolean;
    published: boolean;
    coverImage?: string;
  }>;
  terms: {
    title: string;
    lastUpdated: string;
    intro: string;
    sections: Array<{ id: string; title: string; body: string }>;
  };
  updatedAt?: string;
}

interface InfoPortalPageProps {
  initialTab?: InfoTab;
  onTabChange?: (tab: InfoTab) => void;
  onStartChat: () => void;
}

const STATUS_LABELS: Record<'active' | 'beta' | 'roadmap', string> = {
  active: 'Disponible',
  beta: 'Beta',
  roadmap: 'Próximamente',
};

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function InfoPortalPage({
  initialTab = 'about',
  onTabChange,
  onStartChat,
}: InfoPortalPageProps) {
  const [tab, setTab] = useState<InfoTab>(initialTab);
  const [content, setContent] = useState<SiteContentResponse | null>(null);
  const [models, setModels] = useState<PublicModelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [blogFilter, setBlogFilter] = useState<'Todo' | 'Avances' | 'Blog' | 'Novedades'>('Todo');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiRequest<SiteContentResponse>('/api/site-content'),
      apiRequest<{ models: PublicModelItem[] }>('/api/models').catch(() => ({ models: [] })),
    ])
      .then(([siteRes, modelsRes]) => {
        if (!active) return;
        setContent(siteRes);
        setModels(modelsRes.models ?? []);
      })
      .catch(() => {
        if (active) setContent(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectTab = (next: InfoTab) => {
    setTab(next);
    onTabChange?.(next);
  };

  const filteredPosts = useMemo(() => {
    if (!content) return [];
    if (blogFilter === 'Todo') return content.posts;
    return content.posts.filter((p) => p.category === blogFilter);
  }, [content, blogFilter]);

  const activePost = useMemo(
    () => content?.posts.find((p) => p.id === selectedPostId) ?? null,
    [content, selectedPostId],
  );

  if (loading) {
    return (
      <div className="h-full overflow-y-auto bg-[#090909] px-4 sm:px-8 py-12">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="h-72 rounded-xl bg-[#121212] border border-[#242424] animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-32 rounded-xl bg-[#121212] border border-[#242424] animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!content) {
    return (
      <div className="h-full overflow-y-auto bg-[#090909] px-4 sm:px-8 py-20 text-center">
        <p className="text-sm text-[#A3A3A3]">
          No se pudo cargar la información del sitio en este momento.
        </p>
      </div>
    );
  }

  const tabs: Array<{ id: InfoTab; label: string }> = [
    { id: 'about', label: 'Sobre nosotros' },
    { id: 'models', label: 'Modelos y familias' },
    { id: 'blog', label: 'Blog y novedades' },
    { id: 'terms', label: 'Términos y condiciones' },
  ];

  return (
    <div className="h-full overflow-y-auto bg-[#090909] text-[#F5F5F5]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-12">
        {/* Navegación interna de la sección Info */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242424] pb-3">
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Secciones de información">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  tab === item.id
                    ? 'bg-[#1A1A1A] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <Button
            variant="primary"
            size="sm"
            icon={<ArrowRight className="w-3.5 h-3.5" />}
            onClick={onStartChat}
          >
            Ir al Chat
          </Button>
        </div>

        {/* SOBRE NOSOTROS */}
        {tab === 'about' && (
          <div className="space-y-16">
            <section className="relative rounded-2xl overflow-hidden border border-[#242424] bg-[#121212] min-h-[380px] flex items-end">
              <img
                src={heroImage}
                alt="Arquitectura minimalista de Kimi IA Core"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-80"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090909] via-[#090909]/70 to-transparent" />
              <div className="relative z-10 max-w-3xl p-7 sm:p-12 space-y-4">
                <p className="text-xs text-[#E53935] font-medium tracking-wide">
                  {content.brand.heroEyebrow}
                </p>
                <h1 className="font-display text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.08] tracking-tight text-balance text-[#F5F5F5]">
                  {content.brand.heroTitle}
                </h1>
                <p className="text-sm sm:text-base text-[#D4D4D4] leading-relaxed max-w-2xl">
                  {content.brand.heroSubtitle}
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    size="md"
                    icon={<ArrowRight className="w-4 h-4" />}
                    onClick={onStartChat}
                  >
                    Abrir Kimi IA
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('models')}
                    className="px-4 py-2 text-sm text-[#D4D4D4] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer"
                  >
                    Explorar familias de IA
                  </button>
                </div>
              </div>
            </section>

            {/* Métricas / Capacidades clave */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-y border-[#242424] py-8">
              {content.brand.metrics.map((metric) => (
                <div key={metric.id} className="space-y-1">
                  <p className="font-display text-2xl font-semibold text-[#F5F5F5] tabular-nums">
                    {metric.value}
                  </p>
                  <p className="text-sm font-medium text-[#D4D4D4]">{metric.label}</p>
                  <p className="text-xs text-[#737373] leading-relaxed">{metric.detail}</p>
                </div>
              ))}
            </section>

            {/* Historia, Misión y Visión */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-7 space-y-4">
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                  Sobre {content.brand.name}
                </h2>
                <p className="text-sm sm:text-[15px] text-[#A3A3A3] leading-relaxed whitespace-pre-line max-w-[68ch]">
                  {content.brand.aboutBody}
                </p>
              </div>
              <div className="lg:col-span-5 space-y-6">
                <div className="pb-6 border-b border-[#242424] space-y-2">
                  <p className="text-xs font-medium text-[#E53935]">Misión</p>
                  <p className="text-sm text-[#D4D4D4] leading-relaxed">{content.brand.mission}</p>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#E53935]">Visión</p>
                  <p className="text-sm text-[#D4D4D4] leading-relaxed">{content.brand.vision}</p>
                </div>
              </div>
            </section>

            {/* Principios editoriales */}
            <section className="space-y-6">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                Cómo trabajamos
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {content.brand.values.map((val) => (
                  <div
                    key={val.id}
                    className="p-6 rounded-xl bg-[#121212] border border-[#242424] space-y-2.5"
                  >
                    <h3 className="font-display text-base font-semibold text-[#F5F5F5]">
                      {val.title}
                    </h3>
                    <p className="text-sm text-[#A3A3A3] leading-relaxed">{val.description}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Destacado de novedades */}
            {content.posts.length > 0 && (
              <section className="space-y-5">
                <div className="flex items-end justify-between gap-4">
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-[#F5F5F5]">
                    Últimos avances y novedades
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('blog')}
                    className="text-xs text-[#A3A3A3] hover:text-[#F5F5F5] underline underline-offset-4 cursor-pointer shrink-0"
                  >
                    Ver todas
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {content.posts.slice(0, 3).map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setSelectedPostId(post.id)}
                      className="text-left p-6 rounded-xl bg-[#121212] border border-[#242424] hover:border-[#3A3A3A] transition-colors space-y-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-xs text-[#737373]">
                        <span className="text-[#E53935]">{post.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{post.publishedAt}</span>
                        <span aria-hidden="true">·</span>
                        <span>{post.readTime}</span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#F5F5F5] leading-snug">
                        {post.title}
                      </h3>
                      <p className="text-xs text-[#A3A3A3] leading-relaxed line-clamp-3">
                        {post.excerpt}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* MODELOS Y FAMILIAS DE IA */}
        {tab === 'models' && (
          <div className="space-y-12">
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-4">
                <p className="text-xs font-medium text-[#E53935]">Arquitectura modular</p>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-balance text-[#F5F5F5]">
                  Familias de inteligencia diseñadas por propósito
                </h1>
                <p className="text-sm sm:text-[15px] text-[#A3A3A3] leading-relaxed max-w-[58ch]">
                  Cada familia prioriza un equilibrio distinto entre velocidad, razonamiento, análisis
                  multimodal y costo para que siempre elijas el motor adecuado desde el chat o la API.
                </p>
              </div>
              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-[#242424] bg-[#121212] min-h-[260px]">
                <img
                  src={modelsImage}
                  alt="Visualización de las familias de modelos de Kimi IA Core"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {content.families.map((family) => (
                <div
                  key={family.id}
                  className="p-6 rounded-xl bg-[#121212] border border-[#242424] flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#E53935] font-medium">
                        {STATUS_LABELS[family.status] ?? family.status}
                      </span>
                      <span className="text-[#737373] font-mono tabular-nums">
                        {family.contextWindow}
                      </span>
                    </div>
                    <div>
                      <h2 className="font-display text-xl font-semibold text-[#F5F5F5]">
                        {family.name}
                      </h2>
                      <p className="text-sm text-[#D4D4D4] mt-1">{family.tagline}</p>
                    </div>
                    <p className="text-sm text-[#A3A3A3] leading-relaxed">{family.description}</p>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-[#242424] text-xs">
                    <div className="text-[#A3A3A3]">
                      <span className="text-[#737373]">Ideal para: </span>
                      {family.recommendedFor}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#737373]">
                      {family.strengths.map((st, idx) => (
                        <span key={st}>
                          {idx > 0 && <span className="mr-2" aria-hidden="true">·</span>}
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </section>

            {/* Catálogo real activo desde el servidor */}
            {models.length > 0 && (
              <section className="space-y-4">
                <h2 className="font-display text-xl font-semibold text-[#F5F5F5]">
                  Modelos activos en la plataforma
                </h2>
                <div className="overflow-x-auto rounded-xl border border-[#242424] bg-[#121212]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#242424] text-[#737373]">
                        <th className="px-4 py-3 font-medium">Modelo</th>
                        <th className="px-4 py-3 font-medium">Categoría</th>
                        <th className="px-4 py-3 font-medium">Contexto</th>
                        <th className="px-4 py-3 font-medium">Multimodal</th>
                        <th className="px-4 py-3 font-medium">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#242424]">
                      {models.map((m) => (
                        <tr key={m.id}>
                          <td className="px-4 py-3.5">
                            <p className="font-medium text-[#F5F5F5]">{m.name}</p>
                            <p className="text-[#737373] mt-0.5">{m.description}</p>
                          </td>
                          <td className="px-4 py-3.5 text-[#D4D4D4] whitespace-nowrap">{m.category}</td>
                          <td className="px-4 py-3.5 font-mono tabular-nums text-[#A3A3A3] whitespace-nowrap">
                            {m.context_window}
                          </td>
                          <td className="px-4 py-3.5 text-[#A3A3A3] whitespace-nowrap">
                            {m.supports_images || m.supports_files ? 'Imágenes y archivos' : 'Texto'}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-[#D4D4D4]">
                            {m.status === 'available'
                              ? 'Disponible'
                              : m.status === 'beta'
                                ? 'Beta'
                                : 'Próximamente'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {/* BLOG, AVANCES Y NOVEDADES */}
        {tab === 'blog' && (
          <div className="space-y-10">
            <section className="relative rounded-2xl overflow-hidden border border-[#242424] bg-[#121212] min-h-[240px] flex items-end">
              <img
                src={journalImage}
                alt="Investigación, blog y novedades de Kimi IA Core"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-70"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#090909] via-[#090909]/65 to-transparent" />
              <div className="relative z-10 p-7 sm:p-10 space-y-2 max-w-2xl">
                <p className="text-xs font-medium text-[#E53935]">Publicaciones y avances</p>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F5F5F5]">
                  Blog, avances y novedades
                </h1>
                <p className="text-sm text-[#D4D4D4] leading-relaxed">
                  Lanzamientos, mejoras de rendimiento y notas técnicas publicadas por el equipo de{' '}
                  {content.brand.organization}.
                </p>
              </div>
            </section>

            {/* Filtro de categorías */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#121212] border border-[#242424] w-fit">
              {(['Todo', 'Novedades', 'Avances', 'Blog'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBlogFilter(cat)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    blogFilter === cat
                      ? 'bg-[#242424] text-[#F5F5F5]'
                      : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredPosts.length === 0 ? (
              <p className="py-12 text-center text-sm text-[#737373]">
                Aún no hay publicaciones en esta categoría.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredPosts.map((post) => (
                  <article
                    key={post.id}
                    className="rounded-xl bg-[#121212] border border-[#242424] overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {isSafeHttpUrl(post.coverImage) && (
                        <div className="h-40 overflow-hidden bg-[#171717]">
                          <img
                            src={post.coverImage}
                            alt={post.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-6 space-y-3">
                        <div className="flex items-center gap-2 text-xs text-[#737373]">
                          <span className="text-[#E53935]">{post.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{post.publishedAt}</span>
                          <span aria-hidden="true">·</span>
                          <span>{post.readTime}</span>
                        </div>
                        <h2 className="font-display text-lg font-semibold text-[#F5F5F5] leading-snug">
                          {post.title}
                        </h2>
                        <p className="text-sm text-[#A3A3A3] leading-relaxed">{post.excerpt}</p>
                      </div>
                    </div>
                    <div className="px-6 pb-5 pt-2 flex items-center justify-between text-xs">
                      <span className="text-[#737373] truncate">{post.author}</span>
                      <button
                        type="button"
                        onClick={() => setSelectedPostId(post.id)}
                        className="text-[#F5F5F5] hover:text-[#E53935] font-medium cursor-pointer shrink-0"
                      >
                        Leer artículo
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TÉRMINOS Y CONDICIONES */}
        {tab === 'terms' && (
          <div className="max-w-3xl space-y-8">
            <div className="space-y-2 border-b border-[#242424] pb-6">
              <p className="text-xs text-[#737373]">
                Última actualización: {content.terms.lastUpdated}
              </p>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F5F5F5]">
                {content.terms.title}
              </h1>
              <p className="text-sm text-[#A3A3A3] leading-relaxed">{content.terms.intro}</p>
            </div>

            <div className="space-y-8">
              {content.terms.sections.map((section) => (
                <section key={section.id} className="space-y-2">
                  <h2 className="font-display text-lg font-semibold text-[#F5F5F5]">
                    {section.title}
                  </h2>
                  <p className="text-sm text-[#A3A3A3] leading-relaxed whitespace-pre-line">
                    {section.body}
                  </p>
                </section>
              ))}
            </div>
          </div>
        )}

        {/* Footer silencioso */}
        <footer className="border-t border-[#242424] pt-8 pb-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#737373]">
          <div className="space-y-1">
            <p className="text-[#D4D4D4] font-medium">{content.brand.websiteLabel}</p>
            {content.brand.contactEmail && (
              <p className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                <span>{content.brand.contactEmail}</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className="hover:text-[#F5F5F5] cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        </footer>
      </div>

      {/* Modal lector de artículo */}
      {activePost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 animate-kimi-fade"
          role="dialog"
          aria-modal="true"
          aria-label={activePost.title}
        >
          <div className="flex flex-col w-full max-w-3xl max-h-[88vh] rounded-xl bg-[#0D0D0D] border border-[#242424] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#242424] flex items-start justify-between gap-4 shrink-0">
              <div className="space-y-1 min-w-0">
                <p className="text-xs text-[#737373]">
                  <span className="text-[#E53935]">{activePost.category}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activePost.publishedAt}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activePost.author}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{activePost.readTime}</span>
                </p>
                <h2 className="font-display text-xl font-semibold text-[#F5F5F5] leading-snug">
                  {activePost.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPostId(null)}
                aria-label="Cerrar artículo"
                className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1A1A1A] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-6">
              {isSafeHttpUrl(activePost.coverImage) && (
                <img
                  src={activePost.coverImage}
                  alt={activePost.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-56 object-cover rounded-xl mb-6 border border-[#242424]"
                />
              )}
              <MarkdownContent content={activePost.content} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
