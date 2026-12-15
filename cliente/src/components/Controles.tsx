import type { ButtonHTMLAttributes, ReactNode } from 'react';

// Piezas de formulario y botones del sistema visual del boceto. Los estilos de enfoque
// (el aro azul al navegar con el teclado) vienen de ".sistema-rl" en App.css.

const BASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-[18px] text-[14.5px] font-semibold whitespace-nowrap disabled:cursor-wait disabled:opacity-60';

const VARIANTES = {
  primario: 'border-acento bg-acento text-white hover:brightness-110',
  // Con borde, para la acción que acompaña a la principal (boceto 08: "Ver préstamo actual").
  secundario: 'border-acento bg-white text-acento hover:bg-rl-hover',
  texto: 'border-transparent bg-transparent text-acento hover:underline',
  peligro: 'border-rl-peligro bg-white text-rl-peligro hover:bg-rl-hover',
} as const;

// Las clases de un botón, para un enlace que se ve como botón (ver EnlaceBoton).
export const clasesDeBoton = (variante: keyof typeof VARIANTES = 'primario'): string =>
  `${BASE_BOTON} ${VARIANTES[variante]}`;

export function Boton({
  variante = 'primario',
  className = '',
  ...resto
}: { variante?: keyof typeof VARIANTES } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...resto}
      className={`${BASE_BOTON} ${VARIANTES[variante]} ${className}`}
    />
  );
}

export function Titulo({ children }: { children: ReactNode }) {
  return (
    <h1 className="m-0 font-display text-[clamp(25px,3vw,33px)] leading-[1.08] font-extrabold tracking-tight text-balance [font-stretch:125%]">
      {children}
    </h1>
  );
}

const CLASE_ENTRADA =
  'min-h-11 w-full min-w-0 rounded-lg border border-rl-entrada bg-white px-3 text-rl-tinta';

function Etiqueta({
  etiqueta,
  ayuda,
  children,
}: {
  etiqueta: string;
  ayuda?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-[13.5px] font-semibold">
      {etiqueta}
      {children}
      {ayuda && <span className="text-[13px] font-normal text-rl-suave">{ayuda}</span>}
    </label>
  );
}

export function Campo({
  etiqueta,
  tipo,
  valor,
  alCambiar,
  requerido = false,
  ayuda,
  maxLength,
  min,
  max,
  lista,
  placeholder,
  autoComplete,
}: {
  etiqueta: string;
  tipo: 'text' | 'email' | 'number' | 'date';
  valor: string;
  alCambiar: (valor: string) => void;
  requerido?: boolean;
  ayuda?: string;
  maxLength?: number;
  // Para fechas: la primera y la última que se pueden elegir ("AAAA-MM-DD").
  min?: string;
  max?: string;
  // id de un <datalist> con sugerencias para escribir.
  lista?: string;
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <Etiqueta etiqueta={etiqueta} ayuda={ayuda}>
      <input
        type={tipo}
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        required={requerido}
        min={tipo === 'number' ? 1 : min}
        max={max}
        list={lista}
        placeholder={placeholder}
        autoComplete={autoComplete}
        step={tipo === 'number' ? 1 : undefined}
        maxLength={maxLength}
        className={`${CLASE_ENTRADA} font-normal`}
      />
    </Etiqueta>
  );
}

export function Selector({
  etiqueta,
  valor,
  alCambiar,
  opciones,
}: {
  etiqueta: string;
  valor: string;
  alCambiar: (valor: string) => void;
  opciones: string[];
}) {
  return (
    <Etiqueta etiqueta={etiqueta}>
      <select
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        required
        className={`${CLASE_ENTRADA} font-normal capitalize`}
      >
        {opciones.map((opcion) => (
          <option key={opcion} value={opcion}>
            {opcion}
          </option>
        ))}
      </select>
    </Etiqueta>
  );
}

export function AreaTexto({
  etiqueta,
  valor,
  alCambiar,
  placeholder,
  ayuda,
  maxLength,
  requerido = true,
}: {
  etiqueta: string;
  valor: string;
  alCambiar: (valor: string) => void;
  placeholder: string;
  ayuda?: string;
  maxLength: number;
  requerido?: boolean;
}) {
  return (
    <Etiqueta etiqueta={etiqueta} ayuda={ayuda}>
      <textarea
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        required={requerido}
        rows={3}
        className={`${CLASE_ENTRADA} resize-y py-2.5 font-normal`}
      />
    </Etiqueta>
  );
}

// role="alert" hace que los lectores de pantalla anuncien el error al aparecer.
// El error de una carga con su botón para volver a intentarlo.
export function ErrorConReintento({
  mensaje,
  reintentar,
}: {
  mensaje: string;
  reintentar: () => Promise<unknown>;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <Alerta mensaje={mensaje} />
      <Boton variante="texto" onClick={() => void reintentar()}>
        Reintentar
      </Boton>
    </div>
  );
}

export function Alerta({ mensaje }: { mensaje: string | null }) {
  if (mensaje === null) return null;
  return (
    <p
      role="alert"
      className="m-0 rounded-lg border border-rl-peligro/30 bg-[#fdeee8] px-3 py-2.5 text-sm text-rl-peligro"
    >
      {mensaje}
    </p>
  );
}
