import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

// Las tablas de la aplicación (equipos, préstamos). El espaciado vive aquí, una sola vez:
//   - "compacta": la de equipos, con muchas columnas; estrecha el margen hasta 1280 px (xl).
//   - "amplia": la de préstamos, con pocas columnas y filas más altas.
// Celda lee la densidad de la Tabla que la contiene, así que no hay que repetirla en cada celda.
type Densidad = 'compacta' | 'amplia';

const MARGEN_LATERAL: Record<Densidad, string> = {
  compacta: 'px-3 xl:px-[18px]',
  amplia: 'px-[18px]',
};
const MARGEN_CELDA: Record<Densidad, string> = {
  compacta: 'py-[9px]',
  amplia: 'py-4',
};

const DensidadTabla = createContext<Densidad>('amplia');

export function Tabla({
  columnas,
  densidad,
  anchoMinimo,
  children,
}: {
  columnas: string[];
  densidad: Densidad;
  // Clase de Tailwind con el ancho mínimo (por ejemplo "min-w-[640px]"): por debajo, la tabla
  // se desplaza de lado dentro de su caja en vez de apretar las columnas.
  anchoMinimo: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-rl-linea bg-white">
      <table className={`w-full ${anchoMinimo} border-collapse text-left`}>
        <thead>
          <tr className="border-b border-rl-linea font-datos text-[11.5px] font-medium tracking-[0.06em] text-rl-suave uppercase">
            {columnas.map((columna) => (
              <th
                key={columna}
                scope="col"
                className={`${MARGEN_LATERAL[densidad]} py-2.5 font-medium`}
              >
                {columna}
              </th>
            ))}
          </tr>
        </thead>
        <DensidadTabla value={densidad}>
          <tbody>{children}</tbody>
        </DensidadTabla>
      </table>
    </div>
  );
}

// Una celda con el espaciado de su tabla. "className" añade lo propio de la columna (texto
// pequeño, tipografía de datos...).
export function Celda({ className = '', children }: { className?: string; children: ReactNode }) {
  const densidad = useContext(DensidadTabla);
  return (
    <td className={`${MARGEN_LATERAL[densidad]} ${MARGEN_CELDA[densidad]} ${className}`}>
      {children}
    </td>
  );
}
