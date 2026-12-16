import { NOMBRE_ESTADO } from '../solicitudes.ts';
import type { EstadoSolicitud } from '../solicitudes.ts';

// Como el resto de píldoras, el estado nunca se dice solo con color: lleva texto y un símbolo
// (y la rechazada, además, borde discontinuo).
const ESTILO: Record<EstadoSolicitud, { simbolo: string; clases: string }> = {
  en_revision: { simbolo: '◆', clases: 'bg-rl-arena text-rl-tinta' },
  aprobada: { simbolo: '●', clases: 'bg-rl-verde text-rl-tinta' },
  rechazada: {
    simbolo: '–',
    clases: 'border border-dashed border-rl-suave bg-white text-rl-suave',
  },
};

export default function PildoraSolicitud({ estado }: { estado: EstadoSolicitud }) {
  const { simbolo, clases } = ESTILO[estado];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] leading-tight font-semibold whitespace-nowrap ${clases}`}
    >
      <span aria-hidden="true" className="text-[10px]">
        {simbolo}
      </span>
      {NOMBRE_ESTADO[estado]}
    </span>
  );
}
