import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

interface HtmlPreviewModalProps {
  open: boolean;
  onClose: () => void;
  code: string;
  language?: string;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';

const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https:; img-src data: https: blob:; font-src data: https:; media-src data: https:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none';";

function buildSandboxedDocument(rawCode: string, language: string): string {
  const trimmed = rawCode.trim();
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}" />`;
  const isFullHtml = /<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);

  if (isFullHtml) {
    if (/<head[\s>]/i.test(trimmed)) {
      return trimmed.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}`);
    }
    return trimmed.replace(/<html([^>]*)>/i, `<html$1><head>${cspMeta}</head>`);
  }

  if (language.toLowerCase() === 'svg' || /^<svg[\s>]/i.test(trimmed)) {
    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${cspMeta}
<style>
  html, body { margin: 0; padding: 24px; min-height: 100vh; box-sizing: border-box; background: #111111; color: #f5f5f5; display: flex; align-items: center; justify-content: center; font-family: system-ui, -apple-system, sans-serif; }
  svg { max-width: 100%; height: auto; }
</style>
</head>
<body>${trimmed}</body>
</html>`;
  }

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${cspMeta}
<style>
  html, body { margin: 0; padding: 20px; box-sizing: border-box; background: #ffffff; color: #111111; font-family: system-ui, -apple-system, sans-serif; }
</style>
</head>
<body>
${trimmed}
</body>
</html>`;
}

export function HtmlPreviewModal({
  open,
  onClose,
  code,
  language = 'html',
}: HtmlPreviewModalProps) {
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copied, setCopied] = useState(false);

  const srcDoc = useMemo(() => buildSandboxedDocument(code, language), [code, language]);

  if (!open) return null;

  const widthClass =
    viewport === 'mobile'
      ? 'w-[390px] max-w-full'
      : viewport === 'tablet'
        ? 'w-[768px] max-w-full'
        : 'w-full';

  const handleDownload = () => {
    const ext = language.toLowerCase() === 'svg' ? 'svg' : 'html';
    const mime = ext === 'svg' ? 'image/svg+xml' : 'text/html;charset=utf-8';
    const contentToSave = ext === 'svg' ? code : buildSandboxedDocument(code, language);
    const blob = new Blob([contentToSave], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kimi-preview.${ext}`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 animate-kimi-fade"
      role="dialog"
      aria-modal="true"
      aria-label="Vista previa HTML aislada"
    >
      <div className="flex flex-col w-full max-w-6xl h-[90vh] rounded-xl bg-[#0D0D0D] border border-[#242424] overflow-hidden shadow-2xl">
        {/* Barra superior */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#242424] bg-[#121212] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#090909] border border-[#242424]">
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  tab === 'preview'
                    ? 'bg-[#242424] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Vista previa</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('code')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  tab === 'code'
                    ? 'bg-[#242424] text-[#F5F5F5]'
                    : 'text-[#A3A3A3] hover:text-[#F5F5F5]'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Código</span>
              </button>
            </div>

            {tab === 'preview' && (
              <div className="hidden sm:inline-flex items-center p-0.5 rounded-lg bg-[#090909] border border-[#242424]">
                {(
                  [
                    { id: 'desktop', label: 'Escritorio', icon: <Monitor className="w-3.5 h-3.5" /> },
                    { id: 'tablet', label: 'Tablet', icon: <Tablet className="w-3.5 h-3.5" /> },
                    { id: 'mobile', label: 'Móvil', icon: <Smartphone className="w-3.5 h-3.5" /> },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => setViewport(item.id)}
                    className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                      viewport === item.id
                        ? 'bg-[#242424] text-[#F5F5F5]'
                        : 'text-[#737373] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {item.icon}
                  </button>
                ))}
              </div>
            )}

            <span className="hidden md:inline text-[11px] text-[#737373] truncate">
              Entorno aislado y seguro
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {tab === 'preview' && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                title="Recargar vista previa"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1E1E1E] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Recargar</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1E1E1E] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                  <span className="hidden sm:inline">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Copiar</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1E1E1E] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Descargar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa"
              className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-[#F5F5F5] hover:bg-[#1E1E1E] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Contenido */}
        <div className="flex-1 min-h-0 overflow-auto bg-[#070707] p-3 sm:p-5 flex justify-center">
          {tab === 'preview' ? (
            <div
              className={`${widthClass} h-full min-h-[360px] rounded-lg border border-[#242424] bg-white overflow-hidden transition-all`}
            >
              <iframe
                key={reloadNonce}
                title="Vista previa HTML aislada"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={srcDoc}
                className="w-full h-full border-0 bg-white"
              />
            </div>
          ) : (
            <pre className="w-full h-full overflow-auto rounded-lg border border-[#242424] bg-[#0D0D0D] p-4 font-mono text-[13px] leading-relaxed text-[#E5E5E5]">
              <code>{code}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
