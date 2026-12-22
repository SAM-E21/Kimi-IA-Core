import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const ICONS = {
  info: <Info className="w-4 h-4 text-[#A3A3A3]" />,
  success: <CheckCircle2 className="w-4 h-4 text-[#4ADE80]" />,
  warning: <AlertCircle className="w-4 h-4 text-[#FBBF24]" />,
  error: <AlertCircle className="w-4 h-4 text-[#F87171]" />,
};

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg bg-[#151515] border border-[#2A2A2A] shadow-lg shadow-black/40 animate-kimi-toast"
        >
          <span className="mt-0.5 shrink-0">{ICONS[toast.variant]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[#F5F5F5] leading-snug">{toast.title}</p>
            {toast.description && (
              <p className="mt-0.5 text-xs text-[#A3A3A3] leading-relaxed">{toast.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Cerrar notificación"
            className="text-[#737373] hover:text-[#F5F5F5] transition-colors p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
