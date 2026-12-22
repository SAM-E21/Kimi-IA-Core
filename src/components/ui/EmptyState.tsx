import type { ReactNode } from 'react';
import { Button } from './Button';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 rounded-xl border border-dashed border-[#242424] bg-[#0D0D0D]">
      <div className="w-10 h-10 rounded-lg bg-[#151515] border border-[#242424] flex items-center justify-center text-[#A3A3A3] mb-4">
        {icon}
      </div>
      <h3 className="font-display text-base font-semibold text-[#F5F5F5]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#A3A3A3] max-w-md leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction} className="mt-5">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
