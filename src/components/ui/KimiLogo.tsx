interface KimiLogoProps {
  size?: number;
  className?: string;
}

/**
 * Símbolo geométrico independiente de Kimi IA Core (KimiTech).
 * Construido con planos angulares en blanco y acento rojo #E53935.
 */
export function KimiLogo({ size = 28, className = '' }: KimiLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7" fill="#151515" stroke="#242424" strokeWidth="1" />
      <path d="M9.5 8.5H13V23.5H9.5V8.5Z" fill="#F5F5F5" />
      <path d="M13 15.8L20.8 8.5H24.6L16.2 16.4L13 15.8Z" fill="#F5F5F5" />
      <path d="M15.8 16.2L24.6 23.5H20.4L13.1 17.4L15.8 16.2Z" fill="#E53935" />
    </svg>
  );
}
