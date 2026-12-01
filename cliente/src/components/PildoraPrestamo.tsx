import { textoEstado } from '../prestamos.ts';
import type { EstadoPrestamo } from '../prestamos.ts';

// Como en el boceto, el estado nunca se dice solo con color: lleva texto y un símbolo.
const ESTILO: Record<EstadoPrestamo['tipo'], { simbolo: string; clases: string }> = {
  tarde: { simbolo: '▲', clases: 'bg-[#ff8257] text-rl-tinta' },
  hoy: { simbolo: '○', clases: 'bg-rl-foco text-white' },
  quedan: { simbolo: '○', clases: 'bg-rl-celeste text-rl-teal' },
  devuelto: { simbolo: '✓', clases: 'bg-[#e4e0f7] text-rl-indigo' },
};

export default function PildoraPrestamo({ estado }: { estado: EstadoPrestamo }) {
  const { simbolo, clases } = ESTILO[estado.tipo];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] leading-tight font-semibold whitespace-nowrap ${clases}`}
    >
      <span aria-hidden="true" className="text-[10px]">
        {simbolo}
      </span>
      {textoEstado(estado)}
    </span>
  );
}
