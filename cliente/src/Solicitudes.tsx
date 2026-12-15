import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { pedir } from './api.ts';
import { Alerta, Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import DialogoRechazarSolicitud from './components/DialogoRechazarSolicitud.tsx';
import { Icono } from './components/Iconos.tsx';
import Paginacion from './components/Paginacion.tsx';
import Pastilla from './components/Pastilla.tsx';
import PildoraSolicitud from './components/PildoraSolicitud.tsx';
import { nombreDe } from './formato.ts';
import {
  avisoDeAprobada,
  avisoDeRechazada,
  conteosDeFiltros,
  falloAlResponder,
  NOMBRE_TIPO,
  parametrosDeVistaSolicitudes,
  pedidoDeLaBandeja,
  prestamoDeAprobada,
  vistaSolicitudesDesdeUrl,
} from './solicitudes.ts';
import type { FiltroSolicitudes, Solicitud } from './solicitudes.ts';
import { useRecargarSolicitudes } from './SolicitudesContexto.tsx';
import { useSolicitudes } from './useSolicitudes.ts';

// El encargado empieza viendo lo que espera respuesta; el resto se consulta con los filtros.
const FILTRO_INICIAL: FiltroSolicitudes = 'en_revision';
const ORDEN_FILTROS: FiltroSolicitudes[] = ['en_revision', 'aprobadas', 'rechazadas', 'todas'];
const ETIQUETAS: Record<FiltroSolicitudes, string> = {
  todas: 'Todas',
  en_revision: 'En revisión',
  aprobadas: 'Aprobadas',
  rechazadas: 'Rechazadas',
};
const TEXTO_VACIO: Record<FiltroSolicitudes, string> = {
  en_revision: 'No hay solicitudes esperando respuesta.',
  aprobadas: 'Todavía no se ha aprobado ninguna solicitud.',
  rechazadas: 'Todavía no se ha rechazado ninguna solicitud.',
  todas: 'Todavía nadie ha pedido nada.',
};

// Lo último que pasó al responder: una confirmación (con un enlace al préstamo si lo hay) o un
// error que ya no tiene tarjeta donde mostrarse (porque la solicitud salió de la lista).
interface Resultado {
  texto: string;
  enlace: string | null;
  tipo: 'listo' | 'error';
}

interface ErrorAprobar {
  mensaje: string;
  // Que no se pudo cumplir (equipo ya prestado, fechas pasadas…): la solicitud sigue en revisión y
  // lo que cabe es rechazarla explicando.
  rechazable: boolean;
}

// Solicitudes (boceto 45), para el encargado: lo que piden los usuarios. Aprobar un equipo CREA el
// préstamo con los datos de la solicitud; aprobar más tiempo mueve el vencimiento del préstamo. Si
// el servidor dice que no se puede (409: el equipo ya salió, las fechas pasaron, otra persona ya la
// respondió), se ve en la tarjeta con el motivo y la solicitud sigue en revisión para rechazarla con
// una explicación. El filtro y la página viven en la dirección.
export default function Solicitudes() {
  const [params, setParams] = useSearchParams();
  const vista = vistaSolicitudesDesdeUrl(params, FILTRO_INICIAL);
  const { carga, recargar, actualizando } = useSolicitudes(vista);
  const recargarContador = useRecargarSolicitudes();

  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [aprobando, setAprobando] = useState<number | null>(null);
  const [errores, setErrores] = useState<Record<number, ErrorAprobar>>({});
  const [rechazando, setRechazando] = useState<Solicitud | null>(null);

  const datos = carga.estado === 'listo' ? carga.datos : null;
  const conteos = datos ? conteosDeFiltros(datos.conteos) : null;

  function irA(filtro: FiltroSolicitudes, pagina: number) {
    setParams(parametrosDeVistaSolicitudes({ filtro, pagina }, FILTRO_INICIAL));
  }

  // Después de responder (o de enterarse de que otra persona lo hizo) se vuelven a leer la lista y
  // el número de la barra lateral.
  function refrescar() {
    void recargar();
    void recargarContador();
  }

  function quitarError(id: number) {
    setErrores((actuales) =>
      Object.fromEntries(Object.entries(actuales).filter(([clave]) => Number(clave) !== id)),
    );
  }

  async function aprobar(solicitud: Solicitud) {
    quitarError(solicitud.id);
    setAprobando(solicitud.id);
    // El cuerpo va vacío (la respuesta al aprobar es opcional), pero el servidor espera un objeto.
    const respuesta = await pedir<{ solicitud: Solicitud; prestamoId: number | null }>(
      `/api/solicitudes/${solicitud.id}/aprobar`,
      { metodo: 'POST', cuerpo: {} },
    );
    setAprobando(null);
    if (respuesta.ok) {
      const aprobada = respuesta.datos.solicitud;
      const prestamo = prestamoDeAprobada(aprobada, respuesta.datos.prestamoId);
      setResultado({
        texto: avisoDeAprobada(aprobada),
        enlace: prestamo === null ? null : `/prestamos/${prestamo}`,
        tipo: 'listo',
      });
      refrescar();
      return;
    }
    switch (falloAlResponder(respuesta.estado, respuesta.cuerpo)) {
      case 'no-aprobable':
        setErrores((actuales) => ({
          ...actuales,
          [solicitud.id]: { mensaje: respuesta.error, rechazable: true },
        }));
        break;
      case 'ya-respondida':
      case 'no-existe':
        // La tarjeta desaparece al recargar: el aviso va arriba, donde sí se ve.
        setResultado({
          texto: `${respuesta.error}. Ya no está en tu lista.`,
          enlace: null,
          tipo: 'error',
        });
        refrescar();
        break;
      default:
        setErrores((actuales) => ({
          ...actuales,
          [solicitud.id]: { mensaje: respuesta.error, rechazable: false },
        }));
    }
  }

  async function rechazar(solicitud: Solicitud, razon: string): Promise<string | null> {
    const respuesta = await pedir<{ solicitud: Solicitud }>(
      `/api/solicitudes/${solicitud.id}/rechazar`,
      { metodo: 'POST', cuerpo: { respuesta: razon } },
    );
    if (respuesta.ok) {
      setResultado({
        texto: avisoDeRechazada(respuesta.datos.solicitud),
        enlace: null,
        tipo: 'listo',
      });
      quitarError(solicitud.id);
      setRechazando(null);
      refrescar();
      return null;
    }
    // Otra persona ya la respondió (o desapareció): se dice aquí, sin cerrar, y la lista se
    // actualiza para que la tarjeta deje de ofrecer lo que ya no se puede.
    const fallo = falloAlResponder(respuesta.estado, respuesta.cuerpo);
    if (fallo === 'ya-respondida' || fallo === 'no-existe') refrescar();
    return respuesta.error;
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <Titulo>Solicitudes</Titulo>
        <p className="m-0 max-w-[680px] text-rl-suave">
          Lo que piden los usuarios. Al aprobar un equipo, confirmas el préstamo con los datos ya
          cargados.
        </p>
      </header>

      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por estado">
        {ORDEN_FILTROS.map((opcion) => (
          <Pastilla key={opcion} activa={vista.filtro === opcion} alPulsar={() => irA(opcion, 1)}>
            {ETIQUETAS[opcion]} {conteos?.[opcion]}
          </Pastilla>
        ))}
      </div>

      {resultado !== null && (
        <div
          role={resultado.tipo === 'error' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border px-4 py-3 ${
            resultado.tipo === 'error'
              ? 'border-rl-peligro/30 bg-[#fdeee8] text-rl-peligro'
              : 'border-rl-linea bg-rl-celeste text-rl-teal'
          }`}
        >
          <span className="min-w-0 flex-[1_1_260px]">{resultado.texto}</span>
          {resultado.enlace !== null && (
            <Link to={resultado.enlace} className="font-semibold underline">
              Ver préstamo
            </Link>
          )}
          <Boton variante="texto" onClick={() => setResultado(null)}>
            Cerrar
          </Boton>
        </div>
      )}

      {carga.estado === 'cargando' && (
        <p className="m-0 text-rl-suave">Cargando las solicitudes…</p>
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
            {datos.solicitudes.map((solicitud) => {
              const equipo = nombreDe(solicitud.equipo);
              const error = errores[solicitud.id];
              const enRevision = solicitud.estado === 'en_revision';
              return (
                <li
                  key={solicitud.id}
                  aria-label={`${solicitud.persona.nombre}, ${equipo}`}
                  className="flex flex-col gap-3 rounded-[10px] border border-rl-linea bg-white px-5 py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                    <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
                      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5 text-[17px] font-bold">
                        {solicitud.persona.nombre} · {equipo}
                        <span className="text-sm font-normal text-rl-suave">
                          {NOMBRE_TIPO[solicitud.tipo]}
                        </span>
                      </p>
                      <p className="m-0 text-rl-suave">{pedidoDeLaBandeja(solicitud)}</p>
                      {!enRevision && solicitud.respuesta !== null && (
                        <p className="m-0 text-sm">Respuesta: {solicitud.respuesta}</p>
                      )}
                    </div>
                    {enRevision ? (
                      <div className="flex flex-wrap gap-2.5">
                        <Boton
                          variante="peligro"
                          aria-label={`Rechazar la solicitud de ${solicitud.persona.nombre} (${equipo})`}
                          disabled={aprobando !== null}
                          onClick={() => setRechazando(solicitud)}
                        >
                          Rechazar
                        </Boton>
                        <Boton
                          aria-label={`Aprobar la solicitud de ${solicitud.persona.nombre} (${equipo})`}
                          disabled={aprobando !== null}
                          onClick={() => void aprobar(solicitud)}
                        >
                          <Icono nombre="check" tamano={17} />
                          {aprobando === solicitud.id ? 'Aprobando…' : 'Aprobar'}
                        </Boton>
                      </div>
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        <PildoraSolicitud estado={solicitud.estado} />
                        {solicitud.respondidaPor !== null && (
                          <span className="text-[13px] text-rl-suave">
                            por {solicitud.respondidaPor}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  {error !== undefined && (
                    <div className="flex flex-col items-start gap-1">
                      <Alerta mensaje={error.mensaje} />
                      {error.rechazable && (
                        <p className="m-0 text-sm text-rl-suave">
                          La solicitud sigue en revisión: puedes rechazarla explicando el motivo.
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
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

      {rechazando !== null && (
        <DialogoRechazarSolicitud
          solicitud={rechazando}
          alEnviar={(razon) => rechazar(rechazando, razon)}
          alCerrar={() => setRechazando(null)}
        />
      )}
    </>
  );
}
