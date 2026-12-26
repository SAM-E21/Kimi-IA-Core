import { Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import type { SiteContentResponse } from '../public/InfoPortalPage';
import type { ToastVariant } from '../../types';

interface AdminSiteContentPageProps {
  onNotify: (title: string, description?: string, variant?: ToastVariant) => void;
}

type EditorTab = 'brand' | 'families' | 'posts' | 'terms';

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || `post-${Date.now()}`
  );
}

export function AdminSiteContentPage({ onNotify }: AdminSiteContentPageProps) {
  const { accessToken } = useAuth();
  const [tab, setTab] = useState<EditorTab>('brand');
  const [content, setContent] = useState<SiteContentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadContent = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const res = await apiRequest<{ content: SiteContentResponse }>('/api/admin/site-content', {
        token: accessToken,
      });
      setContent(res.content);
    } catch (err) {
      onNotify(
        'Error al cargar contenido',
        err instanceof Error ? err.message : undefined,
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, onNotify]);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const handleSave = async () => {
    if (!accessToken || !content) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ content: SiteContentResponse }>('/api/admin/site-content', {
        method: 'PUT',
        token: accessToken,
        body: {
          brand: content.brand,
          families: content.families,
          posts: content.posts,
          terms: content.terms,
        },
      });
      setContent(res.content);
      onNotify('Contenido publicado', 'Los cambios ya son visibles en la sección Info.', 'success');
    } catch (err) {
      onNotify(
        'No se pudo guardar',
        err instanceof Error ? err.message : 'Revisa los campos obligatorios.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading || !content) {
    return (
      <div className="h-full overflow-y-auto p-6 bg-[#090909]">
        <div className="max-w-5xl mx-auto h-64 rounded-xl bg-[#121212] border border-[#242424] animate-pulse" />
      </div>
    );
  }

  const tabs: Array<{ id: EditorTab; label: string }> = [
    { id: 'brand', label: 'Marca y Sobre nosotros' },
    { id: 'families', label: 'Familias de IA' },
    { id: 'posts', label: 'Blog y novedades' },
    { id: 'terms', label: 'Términos y condiciones' },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#090909]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#F5F5F5] tracking-tight">
              Contenido del sitio público
            </h2>
            <p className="mt-1 text-sm text-[#A3A3A3]">
              Edita la presentación de marca, familias de modelos, blog, avances, novedades y términos legales.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadContent()}
              disabled={loading || saving}
            >
              Recargar
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Save className="w-3.5 h-3.5" />}
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? 'Guardando...' : 'Guardar y publicar'}
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#242424] pb-px">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-[#E53935] text-[#F5F5F5]'
                  : 'border-transparent text-[#A3A3A3] hover:text-[#F5F5F5]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* MARCA Y SOBRE NOSOTROS */}
        {tab === 'brand' && (
          <div className="space-y-6">
            <div className="p-6 rounded-xl bg-[#121212] border border-[#242424] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Nombre del producto</label>
                  <input
                    value={content.brand.name}
                    onChange={(e) =>
                      setContent({ ...content, brand: { ...content.brand, name: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Organización</label>
                  <input
                    value={content.brand.organization}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        brand: { ...content.brand, organization: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#D4D4D4] mb-1">Texto superior del Hero</label>
                <input
                  value={content.brand.heroEyebrow}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      brand: { ...content.brand, heroEyebrow: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#D4D4D4] mb-1">Titular principal</label>
                <input
                  value={content.brand.heroTitle}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      brand: { ...content.brand, heroTitle: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#D4D4D4] mb-1">Subtítulo</label>
                <textarea
                  rows={2}
                  value={content.brand.heroSubtitle}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      brand: { ...content.brand, heroSubtitle: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#D4D4D4] mb-1">Sobre nosotros</label>
                <textarea
                  rows={4}
                  value={content.brand.aboutBody}
                  onChange={(e) =>
                    setContent({
                      ...content,
                      brand: { ...content.brand, aboutBody: e.target.value },
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Misión</label>
                  <textarea
                    rows={3}
                    value={content.brand.mission}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        brand: { ...content.brand, mission: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Visión</label>
                  <textarea
                    rows={3}
                    value={content.brand.vision}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        brand: { ...content.brand, vision: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Correo de contacto</label>
                  <input
                    value={content.brand.contactEmail}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        brand: { ...content.brand, contactEmail: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#D4D4D4] mb-1">Etiqueta de pie de página</label>
                  <input
                    value={content.brand.websiteLabel}
                    onChange={(e) =>
                      setContent({
                        ...content,
                        brand: { ...content.brand, websiteLabel: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
              </div>
            </div>

            {/* Métricas */}
            <div className="p-6 rounded-xl bg-[#121212] border border-[#242424] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#F5F5F5]">Indicadores de presentación</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setContent({
                      ...content,
                      brand: {
                        ...content.brand,
                        metrics: [
                          ...content.brand.metrics,
                          {
                            id: `m-${Date.now()}`,
                            value: 'Nuevo',
                            label: 'Etiqueta',
                            detail: 'Descripción breve',
                          },
                        ],
                      },
                    })
                  }
                >
                  Añadir
                </Button>
              </div>
              <div className="space-y-3">
                {content.brand.metrics.map((m, idx) => (
                  <div key={m.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      value={m.value}
                      placeholder="Valor"
                      onChange={(e) => {
                        const next = [...content.brand.metrics];
                        next[idx] = { ...m, value: e.target.value };
                        setContent({ ...content, brand: { ...content.brand, metrics: next } });
                      }}
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                    />
                    <input
                      value={m.label}
                      placeholder="Título"
                      onChange={(e) => {
                        const next = [...content.brand.metrics];
                        next[idx] = { ...m, label: e.target.value };
                        setContent({ ...content, brand: { ...content.brand, metrics: next } });
                      }}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                    />
                    <input
                      value={m.detail}
                      placeholder="Detalle"
                      onChange={(e) => {
                        const next = [...content.brand.metrics];
                        next[idx] = { ...m, detail: e.target.value };
                        setContent({ ...content, brand: { ...content.brand, metrics: next } });
                      }}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setContent({
                          ...content,
                          brand: {
                            ...content.brand,
                            metrics: content.brand.metrics.filter((item) => item.id !== m.id),
                          },
                        })
                      }
                      className="p-1.5 text-[#737373] hover:text-[#F87171] cursor-pointer justify-self-end"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* FAMILIAS DE IA */}
        {tab === 'families' && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setContent({
                    ...content,
                    families: [
                      ...content.families,
                      {
                        id: `fam-${Date.now()}`,
                        name: 'Nueva familia de IA',
                        tagline: 'Resumen breve',
                        description: 'Describe sus capacidades principales.',
                        status: 'active',
                        strengths: ['Rápida', 'Precisa'],
                        recommendedFor: 'Uso general',
                        contextWindow: '128K tokens',
                      },
                    ],
                  })
                }
              >
                Añadir familia
              </Button>
            </div>
            {content.families.map((fam, idx) => (
              <div
                key={fam.id}
                className="p-5 rounded-xl bg-[#121212] border border-[#242424] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={fam.name}
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = { ...fam, name: e.target.value };
                      setContent({ ...content, families: next });
                    }}
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-sm font-semibold rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <select
                    value={fam.status}
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = {
                        ...fam,
                        status: e.target.value as 'active' | 'beta' | 'roadmap',
                      };
                      setContent({ ...content, families: next });
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  >
                    <option value="active">Disponible</option>
                    <option value="beta">Beta</option>
                    <option value="roadmap">Próximamente</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setContent({
                        ...content,
                        families: content.families.filter((item) => item.id !== fam.id),
                      })
                    }
                    className="p-1.5 text-[#737373] hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={fam.tagline}
                    placeholder="Frase corta"
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = { ...fam, tagline: e.target.value };
                      setContent({ ...content, families: next });
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <input
                    value={fam.contextWindow}
                    placeholder="Ventana de contexto"
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = { ...fam, contextWindow: e.target.value };
                      setContent({ ...content, families: next });
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={fam.description}
                  onChange={(e) => {
                    const next = [...content.families];
                    next[idx] = { ...fam, description: e.target.value };
                    setContent({ ...content, families: next });
                  }}
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={fam.recommendedFor}
                    placeholder="Ideal para..."
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = { ...fam, recommendedFor: e.target.value };
                      setContent({ ...content, families: next });
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <input
                    value={fam.strengths.join(', ')}
                    placeholder="Fortalezas separadas por coma"
                    onChange={(e) => {
                      const next = [...content.families];
                      next[idx] = {
                        ...fam,
                        strengths: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      };
                      setContent({ ...content, families: next });
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* BLOG, AVANCES Y NOVEDADES */}
        {tab === 'posts' && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => {
                  const id = `post-${Date.now()}`;
                  const today = new Date().toISOString().slice(0, 10);
                  setContent({
                    ...content,
                    posts: [
                      {
                        id,
                        slug: `nueva-publicacion-${Date.now()}`,
                        title: 'Nueva publicación',
                        category: 'Novedades',
                        excerpt: 'Resumen corto que aparecerá en la tarjeta.',
                        content: 'Escribe aquí el contenido completo en **Markdown**.',
                        author: 'Equipo KimiTech',
                        publishedAt: today,
                        readTime: '3 min',
                        featured: false,
                        published: true,
                        coverImage: '',
                      },
                      ...content.posts,
                    ],
                  });
                }}
              >
                Nueva entrada
              </Button>
            </div>
            {content.posts.map((post, idx) => (
              <div
                key={post.id}
                className="p-5 rounded-xl bg-[#121212] border border-[#242424] space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={post.title}
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = {
                        ...post,
                        title: e.target.value,
                        slug: slugify(e.target.value),
                      };
                      setContent({ ...content, posts: next });
                    }}
                    className="flex-1 min-w-[220px] px-3 py-1.5 text-sm font-semibold rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <select
                    value={post.category}
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = {
                        ...post,
                        category: e.target.value as 'Avances' | 'Blog' | 'Novedades',
                      };
                      setContent({ ...content, posts: next });
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  >
                    <option value="Novedades">Novedades</option>
                    <option value="Avances">Avances</option>
                    <option value="Blog">Blog</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#D4D4D4] px-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={post.published}
                      onChange={(e) => {
                        const next = [...content.posts];
                        next[idx] = { ...post, published: e.target.checked };
                        setContent({ ...content, posts: next });
                      }}
                      className="accent-[#E53935]"
                    />
                    <span>Publicado</span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setContent({
                        ...content,
                        posts: content.posts.filter((item) => item.id !== post.id),
                      })
                    }
                    className="p-1.5 text-[#737373] hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    value={post.author}
                    placeholder="Autor"
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = { ...post, author: e.target.value };
                      setContent({ ...content, posts: next });
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <input
                    value={post.publishedAt}
                    placeholder="YYYY-MM-DD"
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = { ...post, publishedAt: e.target.value };
                      setContent({ ...content, posts: next });
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <input
                    value={post.readTime}
                    placeholder="Ej. 3 min"
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = { ...post, readTime: e.target.value };
                      setContent({ ...content, posts: next });
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <input
                    value={post.coverImage ?? ''}
                    placeholder="URL imagen portada (opcional)"
                    onChange={(e) => {
                      const next = [...content.posts];
                      next[idx] = { ...post, coverImage: e.target.value };
                      setContent({ ...content, posts: next });
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                </div>

                <textarea
                  rows={2}
                  value={post.excerpt}
                  placeholder="Resumen corto"
                  onChange={(e) => {
                    const next = [...content.posts];
                    next[idx] = { ...post, excerpt: e.target.value };
                    setContent({ ...content, posts: next });
                  }}
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
                <textarea
                  rows={5}
                  value={post.content}
                  placeholder="Contenido en Markdown"
                  onChange={(e) => {
                    const next = [...content.posts];
                    next[idx] = { ...post, content: e.target.value };
                    setContent({ ...content, posts: next });
                  }}
                  className="w-full px-3 py-2 text-xs font-mono leading-relaxed rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
            ))}
          </div>
        )}

        {/* TÉRMINOS Y CONDICIONES */}
        {tab === 'terms' && (
          <div className="space-y-4">
            <div className="p-5 rounded-xl bg-[#121212] border border-[#242424] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={content.terms.title}
                  onChange={(e) =>
                    setContent({ ...content, terms: { ...content.terms, title: e.target.value } })
                  }
                  className="sm:col-span-2 px-3 py-2 text-sm rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
                <input
                  value={content.terms.lastUpdated}
                  placeholder="YYYY-MM-DD"
                  onChange={(e) =>
                    setContent({
                      ...content,
                      terms: { ...content.terms, lastUpdated: e.target.value },
                    })
                  }
                  className="px-3 py-2 text-sm font-mono rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
              <textarea
                rows={2}
                value={content.terms.intro}
                onChange={(e) =>
                  setContent({ ...content, terms: { ...content.terms, intro: e.target.value } })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
              />
            </div>

            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setContent({
                    ...content,
                    terms: {
                      ...content.terms,
                      sections: [
                        ...content.terms.sections,
                        {
                          id: `term-${Date.now()}`,
                          title: `${content.terms.sections.length + 1}. Nueva cláusula`,
                          body: 'Redacta el contenido legal aquí.',
                        },
                      ],
                    },
                  })
                }
              >
                Añadir sección
              </Button>
            </div>

            {content.terms.sections.map((sec, idx) => (
              <div
                key={sec.id}
                className="p-5 rounded-xl bg-[#121212] border border-[#242424] space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <input
                    value={sec.title}
                    onChange={(e) => {
                      const next = [...content.terms.sections];
                      next[idx] = { ...sec, title: e.target.value };
                      setContent({ ...content, terms: { ...content.terms, sections: next } });
                    }}
                    className="flex-1 px-3 py-1.5 text-sm font-medium rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setContent({
                        ...content,
                        terms: {
                          ...content.terms,
                          sections: content.terms.sections.filter((item) => item.id !== sec.id),
                        },
                      })
                    }
                    className="p-1.5 text-[#737373] hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={sec.body}
                  onChange={(e) => {
                    const next = [...content.terms.sections];
                    next[idx] = { ...sec, body: e.target.value };
                    setContent({ ...content, terms: { ...content.terms, sections: next } });
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#0D0D0D] border border-[#242424] text-[#F5F5F5]"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
