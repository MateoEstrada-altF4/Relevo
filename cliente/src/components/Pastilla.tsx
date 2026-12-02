import type { ReactNode } from 'react';

// Un filtro en forma de pastilla: marcada cuando está elegida (aria-pressed).
export default function Pastilla({
  activa,
  alPulsar,
  children,
}: {
  activa: boolean;
  alPulsar: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={alPulsar}
      className={`min-h-11 rounded-full border px-4 text-[14.5px] font-semibold ${
        activa
          ? 'border-acento bg-acento text-white'
          : 'border-rl-linea bg-white text-rl-tinta hover:bg-rl-hover'
      }`}
    >
      {children}
    </button>
  );
}
