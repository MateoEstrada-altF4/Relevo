import { useId } from 'react';
import type { ReactNode } from 'react';

// Iconos de línea del boceto. Son decorativos: el texto que los acompaña dice lo mismo.
const TRAZOS = {
  equipos: (
    <>
      <path d="M3 8l9-5 9 5v8l-9 5-9-5z" />
      <path d="M3 8l9 5 9-5M12 13v8" />
    </>
  ),
  prestamos: (
    <>
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 11h6M9 15h6M9 7h3" />
    </>
  ),
  personas: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.8a3.5 3.5 0 010 6.4M18 14.3c2.2.7 3.5 2.6 3.5 5.7" />
    </>
  ),
  mas: <path d="M12 5v14M5 12h14" />,
  lapiz: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  lupa: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  atras: <path d="M19 12H5M11 6l-6 6 6 6" />,
  check: <path d="M5 12l5 5 9-10" />,
  reloj: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  papelera: (
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
    </>
  ),
  escudo: (
    <>
      <path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  alerta: (
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18h.01" />
    </>
  ),
  filtros: <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6" />,
  campana: (
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" />
      <path d="M10 21h4" />
    </>
  ),
  salir: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H10" />,
  cerrar: <path d="M6 6l12 12M18 6L6 18" />,
} satisfies Record<string, ReactNode>;

export type NombreIcono = keyof typeof TRAZOS;

export function Icono({ nombre, tamano = 19 }: { nombre: NombreIcono; tamano?: number }) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      {TRAZOS[nombre]}
    </svg>
  );
}

// La flecha circular de Relevo sola (la «O» del logotipo), para la pantalla de «Solicitud enviada».
// El degradado lleva un id propio por instancia: con varias marcas en la página, un id repetido
// sería HTML inválido.
export function MarcaRelevo({ tamano = 28 }: { tamano?: number }) {
  const idDegradado = useId();
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="flex-none"
    >
      <defs>
        <linearGradient id={idDegradado} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#312783" />
          <stop offset="1" stopColor="#0086FF" />
        </linearGradient>
      </defs>
      <path
        d="M59.19 13.13A38 38 0 0 1 71.25 81.50"
        fill="none"
        stroke={`url(#${idDegradado})`}
        strokeWidth="17"
      />
      <polygon points="54.67,92.69 81.31,96.43 61.18,66.58" fill="#0086FF" />
      <path
        d="M40.81 86.87A38 38 0 0 1 28.75 18.50"
        fill="none"
        stroke={`url(#${idDegradado})`}
        strokeWidth="17"
      />
      <polygon points="45.33,7.31 18.69,3.57 38.82,33.42" fill="#312783" />
    </svg>
  );
}

// Logotipo de Relevo: la palabra con la flecha circular en lugar de la "O".
export function Logo() {
  return (
    <span
      role="img"
      aria-label="Relevo"
      className="inline-flex items-center gap-px font-display text-[27px] leading-none font-black tracking-tight text-rl-tinta [font-stretch:112%]"
    >
      RELEV
      <MarcaRelevo />
    </span>
  );
}
