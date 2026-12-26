import { Check, Copy, Eye } from 'lucide-react';
import { useState } from 'react';
import { HtmlPreviewModal } from './HtmlPreviewModal';

interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  className?: string;
}

function isPreviewableMarkup(language: string, code: string): boolean {
  const lang = language.toLowerCase().trim();
  if (lang === 'html' || lang === 'htm' || lang === 'svg' || lang === 'xhtml') {
    return true;
  }
  const head = code.trim().slice(0, 120).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<svg');
}

export function CodeBlock({ code, language = 'text', filename, className = '' }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const canPreview = isPreviewableMarkup(language, code);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <div
        className={`rounded-lg border border-[#242424] bg-[#0D0D0D] overflow-hidden my-3 ${className}`}
      >
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#242424] bg-[#121212]">
          <span className="font-mono text-[11px] text-[#A3A3A3] tracking-wide truncate">
            {filename ? `${filename} · ${language}` : language}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {canPreview && (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#E53935] hover:text-[#F87171] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Ver vista previa"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Vista previa</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 text-[11px] text-[#A3A3A3] hover:text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Copiar código"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        </div>
        <pre className="p-4 overflow-x-auto text-[13px] leading-relaxed font-mono text-[#E5E5E5]">
          <code>{code}</code>
        </pre>
      </div>

      {canPreview && (
        <HtmlPreviewModal
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          code={code}
          language={language}
        />
      )}
    </>
  );
}
