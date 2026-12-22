import { Info } from 'lucide-react';

interface DemoNoticeProps {
  message: string;
}

export function DemoNotice({ message }: DemoNoticeProps) {
  return (
    <div className="flex items-start sm:items-center gap-2.5 px-4 py-2.5 rounded-lg bg-[#151515] border border-[#242424] text-xs text-[#A3A3A3] leading-relaxed">
      <Info className="w-3.5 h-3.5 text-[#E53935] shrink-0 mt-0.5 sm:mt-0" />
      <span>{message}</span>
    </div>
  );
}
