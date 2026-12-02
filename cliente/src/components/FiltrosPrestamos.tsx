import type { FiltroEstado, PaginaPrestamos } from '../prestamos.ts';
import Pastilla from './Pastilla.tsx';

const ETIQUETAS: Record<FiltroEstado, string> = {
  todos: 'Todos',
  activos: 'Activos',
  vencidos: 'Vencidos',
  devueltos: 'Devueltos',
};

// Los filtros de la lista de préstamos, con cuántos hay de cada estado en todo el historial.
// "Activos" incluye al que vence hoy; "Vencidos" son los abiertos que ya pasaron su fecha prevista.
export default function FiltrosPrestamos({
  activo,
  conteos,
  alElegir,
}: {
  activo: FiltroEstado;
  // Sin conteos (la lista no cargó) las pastillas salen sin número.
  conteos?: PaginaPrestamos['conteos'];
  alElegir: (estado: FiltroEstado) => void;
}) {
  const cantidad = (estado: FiltroEstado): number | null => {
    if (!conteos) return null;
    return estado === 'todos'
      ? conteos.activos + conteos.vencidos + conteos.devueltos
      : conteos[estado];
  };
  return (
    <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por estado">
      {(Object.keys(ETIQUETAS) as FiltroEstado[]).map((estado) => (
        <Pastilla key={estado} activa={activo === estado} alPulsar={() => alElegir(estado)}>
          {ETIQUETAS[estado]} {cantidad(estado)}
        </Pastilla>
      ))}
    </div>
  );
}
