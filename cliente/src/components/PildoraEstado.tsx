import { NOMBRE_ESTADO } from '../formato.ts';
import type { EstadoEquipo } from '../useEquipos.ts';

// El estado nunca se dice solo con color: cada uno lleva su texto y un símbolo distinto.
const ESTILO: Record<EstadoEquipo, { simbolo: string; clases: string }> = {
  disponible: { simbolo: '●', clases: 'bg-rl-verde text-rl-tinta' },
  prestado: { simbolo: '○', clases: 'bg-rl-celeste text-rl-teal' },
  en_mantenimiento: { simbolo: '◆', clases: 'bg-rl-arena text-rl-tinta' },
  de_baja: {
    simbolo: '–',
    clases: 'border border-dashed border-[#8d8ba0] bg-rl-fondo text-rl-suave',
  },
};

export default function PildoraEstado({ estado }: { estado: EstadoEquipo }) {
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
