export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-md bg-[#1C1C1C] ${className}`}
      aria-hidden="true"
    />
  );
}
