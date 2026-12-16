import { Link, useNavigate, useSearchParams } from 'react-router';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import Pastilla from './components/Pastilla.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import { fechaCorta, nombreDe } from './formato.ts';
import {
  conteosDeFiltros,
  estadoDeMiPrestamo,
  filtrarMisPrestamos,
  filtroDesdeUrl,
  FILTROS_MIS_PRESTAMOS,
  urlMiPrestamo,
} from './misPrestamos.ts';
import type { FiltroMisPrestamos } from './misPrestamos.ts';
import { hoyLocal } from './prestamos.ts';
import { useMisPrestamos } from './useMisPrestamos.ts';

const ETIQUETAS: Record<FiltroMisPrestamos, string> = {
  todos: 'Todos',
  activos: 'Activos',
  devueltos: 'Devueltos',
};

const TEXTO_VACIO: Record<FiltroMisPrestamos, string> = {
  todos: 'Todavía no has tenido ningún préstamo.',
  activos: 'No tienes préstamos activos.',
  devueltos: 'Todavía no has devuelto ningún préstamo.',
};

// Mis préstamos (boceto 41): los suyos, abiertos y devueltos, con los filtros Todos / Activos /
// Devueltos. El filtro vive en la dirección (?estado=…): recargar o volver atrás lo conserva. Se
// piden todos los préstamos de la persona (ver useMisPrestamos), así que los filtros y sus números
// son del historial completo.
export default function MisPrestamos() {
  const { carga, recargar } = useMisPrestamos();
  const [params, setParams] = useSearchParams();
  const filtro = filtroDesdeUrl(params.get('estado'));
  const navegar = useNavigate();
  const hoy = hoyLocal();

  const datos = carga.estado === 'listo' ? carga.datos : null;
  const visibles = datos ? filtrarMisPrestamos(datos.prestamos, filtro) : [];
  const conteos = datos ? conteosDeFiltros(datos.conteos) : null;
  // Al abrir un préstamo se guarda la vista, para que «Volver» regrese al mismo filtro.
  const alDetalle = { lista: params.toString() };

  return (
    <>
      <Titulo>Mis préstamos</Titulo>

      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por estado">
        {FILTROS_MIS_PRESTAMOS.map((opcion) => (
          <Pastilla
            key={opcion}
            activa={filtro === opcion}
            alPulsar={() => setParams(opcion === 'todos' ? {} : { estado: opcion })}
          >
            {ETIQUETAS[opcion]} {conteos?.[opcion]}
          </Pastilla>
        ))}
      </div>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando tus préstamos…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {datos &&
        (visibles.length === 0 ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            {TEXTO_VACIO[filtro]}
          </p>
        ) : (
          <Tabla
            columnas={['Equipo', 'Salió', 'Vence', 'Estado']}
            densidad="amplia"
            anchoMinimo="min-w-[560px]"
          >
            {visibles.map((prestamo) => (
              // Toda la fila abre el préstamo; el enlace del nombre es el camino con teclado.
              <tr
                key={prestamo.id}
                onClick={(evento) => {
                  if ((evento.target as Element).closest('a')) return;
                  void navegar(urlMiPrestamo(prestamo.id), { state: alDetalle });
                }}
                className="min-h-[62px] cursor-pointer border-b border-rl-linea last:border-b-0 hover:bg-rl-hover"
              >
                <Celda>
                  <Link
                    to={urlMiPrestamo(prestamo.id)}
                    state={alDetalle}
                    className="font-bold text-rl-tinta hover:underline"
                  >
                    {nombreDe(prestamo.equipo)}
                  </Link>
                </Celda>
                <Celda className="text-sm">{fechaCorta(prestamo.fechaSalida, false)}</Celda>
                <Celda className="text-sm">{fechaCorta(prestamo.fechaPrevista, false)}</Celda>
                <Celda>
                  <PildoraPrestamo estado={estadoDeMiPrestamo(prestamo, hoy)} />
                </Celda>
              </tr>
            ))}
          </Tabla>
        ))}
    </>
  );
}
