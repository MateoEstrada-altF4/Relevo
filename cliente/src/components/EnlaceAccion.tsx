import type { ReactNode } from 'react';

// Una acción de una fila o una tarjeta, escrita como enlace. `etiqueta` es lo que anuncia el
// lector de pantalla: sin ella, todos dirían "Editar" o "Registrar".
export default function EnlaceAccion({
  children,
  etiqueta,
  alPulsar,
  peligro = false,
}: {
  children: ReactNode;
  etiqueta: string;
  alPulsar: () => void;
  peligro?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-label={etiqueta}
      className={`px-0.5 py-3 text-sm font-semibold whitespace-nowrap hover:underline ${peligro ? 'text-rl-peligro' : 'text-acento'}`}
    >
      {children}
    </button>
  );
}
