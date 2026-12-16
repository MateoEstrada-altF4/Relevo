import { useSearchParams } from 'react-router';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import EnlaceBoton from './components/EnlaceBoton.tsx';
import { Icono } from './components/Iconos.tsx';
import Paginacion from './components/Paginacion.tsx';
import Pastilla from './components/Pastilla.tsx';
import PildoraSolicitud from './components/PildoraSolicitud.tsx';
import { urlSolicitar } from './enlacesSolicitudes.ts';
import { nombreDe } from './formato.ts';
import { urlMiPrestamo } from './misPrestamos.ts';
import {
  conteosDeFiltros,
  fechasDeMiSolicitud,
  FILTROS_SOLICITUDES,
  fraseDeMiSolicitud,
  NOMBRE_TIPO,
  parametrosDeVistaSolicitudes,
  vistaSolicitudesDesdeUrl,
} from './solicitudes.ts';
import type { FiltroSolicitudes } from './solicitudes.ts';
import { useSolicitudes } from './useSolicitudes.ts';

const ETIQUETAS: Record<FiltroSolicitudes, string> = {
  todas: 'Todas',
  en_revision: 'En revisión',
  aprobadas: 'Aprobadas',
  rechazadas: 'Rechazadas',
};

const TEXTO_VACIO: Record<FiltroSolicitudes, string> = {
  todas: 'Todavía no has pedido nada. Elige un equipo disponible para solicitarlo.',
  en_revision: 'No tienes solicitudes esperando respuesta.',
  aprobadas: 'Todavía no te han aprobado ninguna solicitud.',
  rechazadas: 'Ninguna de tus solicitudes ha sido rechazada.',
};

// Mis solicitudes (boceto 40): lo que la persona ha pedido (equipos y más tiempo) y en qué quedó,
// con los filtros Todas / En revisión / Aprobadas / Rechazadas. El filtro y la página viven en la
// dirección (?estado=…&pagina=…): recargar o volver atrás los conserva. El servidor entrega solo
// las solicitudes de esta persona.
export default function MisSolicitudes() {
  const [params, setParams] = useSearchParams();
  const vista = vistaSolicitudesDesdeUrl(params, 'todas');
  const { carga, recargar, actualizando } = useSolicitudes(vista);

  const datos = carga.estado === 'listo' ? carga.datos : null;
  const conteos = datos ? conteosDeFiltros(datos.conteos) : null;

  function irA(filtro: FiltroSolicitudes, pagina: number) {
    setParams(parametrosDeVistaSolicitudes({ filtro, pagina }, 'todas'));
  }

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <Titulo>Mis solicitudes</Titulo>
        <EnlaceBoton a={urlSolicitar()}>
          <Icono nombre="mas" tamano={17} />
          Solicitar equipo
        </EnlaceBoton>
      </header>

      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por estado">
        {FILTROS_SOLICITUDES.map((opcion) => (
          <Pastilla key={opcion} activa={vista.filtro === opcion} alPulsar={() => irA(opcion, 1)}>
            {ETIQUETAS[opcion]} {conteos?.[opcion]}
          </Pastilla>
        ))}
      </div>

      {carga.estado === 'cargando' && (
        <p className="m-0 text-rl-suave">Cargando tus solicitudes…</p>
      )}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {datos &&
        (datos.solicitudes.length === 0 ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            {TEXTO_VACIO[vista.filtro]}
          </p>
        ) : (
          <ul
            aria-busy={actualizando}
            className={`m-0 flex list-none flex-col gap-3.5 p-0 ${actualizando ? 'opacity-60' : ''}`}
          >
            {datos.solicitudes.map((solicitud) => (
              <li
                key={solicitud.id}
                aria-label={`${nombreDe(solicitud.equipo)}, ${NOMBRE_TIPO[solicitud.tipo].toLowerCase()}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-[10px] border border-rl-linea bg-white px-5 py-4"
              >
                <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
                  <p className="m-0 flex flex-wrap items-baseline gap-x-2.5 text-[17px] font-bold">
                    {nombreDe(solicitud.equipo)}
                    <span className="text-sm font-normal text-rl-suave">
                      {NOMBRE_TIPO[solicitud.tipo]}
                    </span>
                  </p>
                  <p className="m-0 text-sm text-rl-suave">{fechasDeMiSolicitud(solicitud)}</p>
                  <p className="m-0">{fraseDeMiSolicitud(solicitud)}</p>
                  {solicitud.estado === 'aprobada' && (
                    // Más tiempo: el préstamo alargado. Equipo: la solicitud no guarda el préstamo
                    // que nació de ella, así que se lleva a la lista de préstamos.
                    <EnlaceBoton
                      a={
                        solicitud.prestamo !== null
                          ? urlMiPrestamo(solicitud.prestamo.id)
                          : '/mis-prestamos'
                      }
                      variante="texto"
                      etiqueta={`Ver ${solicitud.prestamo !== null ? 'el préstamo' : 'mis préstamos'} de ${nombreDe(solicitud.equipo)}`}
                    >
                      {solicitud.prestamo !== null ? 'Ver mi préstamo' : 'Ver mis préstamos'}
                    </EnlaceBoton>
                  )}
                </div>
                <PildoraSolicitud estado={solicitud.estado} />
              </li>
            ))}
          </ul>
        ))}

      {datos && (
        <Paginacion
          pagina={datos.pagina}
          paginas={datos.paginas}
          ocupada={actualizando}
          alIr={(pagina) => irA(vista.filtro, pagina)}
        />
      )}
    </>
  );
}
