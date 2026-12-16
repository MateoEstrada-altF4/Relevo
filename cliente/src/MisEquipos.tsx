import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import EnlaceBoton from './components/EnlaceBoton.tsx';
import { Icono } from './components/Iconos.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import { SOLICITUDES_LISTAS, urlMasTiempo, urlSolicitar } from './enlacesSolicitudes.ts';
import { nombreDe } from './formato.ts';
import {
  contarVencidos,
  enMisManos,
  estadoDeMiPrestamo,
  frasePrestamo,
  pieDeMiEquipo,
  textoDisponibles,
  textoVencidos,
  urlMiPrestamo,
} from './misPrestamos.ts';
import { hoyLocal } from './prestamos.ts';
import { useDisponibles } from './useDisponibles.ts';
import { useMisPrestamos } from './useMisPrestamos.ts';
import type { UsuarioSesion } from './useSesion.ts';

// Inicio del rol usuario (bocetos 35 y 36): lo que tiene en las manos ahora y, si alguno ya se pasó
// de fecha, la franja naranja de arriba (el boceto 36 es esta misma pantalla con un equipo vencido).
// El estado se calcula con la fecha de quien mira. Quien decide qué ve cada cuenta es el servidor:
// la lista ya viene limitada a la persona de la cuenta.
export default function MisEquipos({ usuario }: { usuario: UsuarioSesion }) {
  const { carga, recargar } = useMisPrestamos();
  const disponibles = useDisponibles();
  const hoy = hoyLocal();
  const primerNombre = usuario.nombre.split(/\s+/)[0];

  const lista = carga.estado === 'listo' ? enMisManos(carga.datos.prestamos) : [];
  const vencidos = carga.estado === 'listo' ? contarVencidos(carga.datos.prestamos, hoy) : 0;

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <Titulo>Hola, {primerNombre}</Titulo>
        {SOLICITUDES_LISTAS && (
          <EnlaceBoton a={urlSolicitar()}>
            <Icono nombre="mas" tamano={17} />
            Solicitar equipo
          </EnlaceBoton>
        )}
      </header>

      {vencidos > 0 && (
        <p
          role="status"
          className="m-0 flex items-center gap-3 rounded-xl bg-rl-aviso px-4 py-3.5 text-rl-tinta"
        >
          <Icono nombre="alerta" tamano={22} />
          <span>
            <strong>{textoVencidos(vencidos)}</strong> Devuélvelo lo antes posible.
          </span>
        </p>
      )}

      <section aria-labelledby="ahora" className="flex flex-col gap-3.5">
        <h2 id="ahora" className="m-0 font-display text-[19px] font-extrabold [font-stretch:112%]">
          Lo que tienes ahora
        </h2>

        {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando tus equipos…</p>}
        {carga.estado === 'error' && (
          <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
        )}
        {carga.estado === 'listo' &&
          (lista.length === 0 ? (
            <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
              No tienes ningún equipo en préstamo. Mira cuáles hay en «Disponibles».
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
              {lista.map((prestamo) => {
                const vencido = estadoDeMiPrestamo(prestamo, hoy).tipo === 'tarde';
                return (
                  <li
                    key={prestamo.id}
                    aria-label={nombreDe(prestamo.equipo)}
                    className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-[14px] border border-rl-linea bg-white p-5"
                  >
                    <div className="w-[172px] flex-none">
                      <TarjetaEquipo
                        tipo={prestamo.equipo.tipo}
                        numero={prestamo.equipo.numero}
                        estado="prestado"
                        proximoMantenimiento={null}
                        pie={{
                          titulo: 'Lo tienes tú',
                          detalle: pieDeMiEquipo(prestamo, hoy),
                          fondo: vencido ? 'aviso' : 'prestado',
                        }}
                      />
                    </div>
                    <div className="flex min-w-0 flex-[1_1_260px] flex-col items-start gap-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        <h3 className="m-0 font-display text-[24px] font-extrabold [font-stretch:112%]">
                          {nombreDe(prestamo.equipo)}
                        </h3>
                        <PildoraPrestamo estado={estadoDeMiPrestamo(prestamo, hoy)} />
                      </div>
                      <p className="m-0">{frasePrestamo(prestamo, hoy)}</p>
                      <div className="flex flex-wrap items-center gap-3">
                        <EnlaceBoton
                          a={urlMiPrestamo(prestamo.id)}
                          variante="secundario"
                          etiqueta={`Ver préstamo de ${nombreDe(prestamo.equipo)}`}
                        >
                          Ver préstamo
                        </EnlaceBoton>
                        {/* Enganche del PR de solicitudes (#47): pedir más tiempo. */}
                        {SOLICITUDES_LISTAS && !prestamo.conSolicitudPendiente && (
                          <EnlaceBoton
                            a={urlMasTiempo(prestamo.id)}
                            variante="texto"
                            etiqueta={`Pedir más tiempo para ${nombreDe(prestamo.equipo)}`}
                          >
                            Pedir más tiempo
                          </EnlaceBoton>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ))}
      </section>

      <section
        aria-labelledby="disponibles-ahora"
        className="flex max-w-[640px] flex-col gap-3 rounded-[14px] border border-rl-linea bg-white p-5"
      >
        <h2
          id="disponibles-ahora"
          className="m-0 font-display text-[19px] font-extrabold [font-stretch:112%]"
        >
          Disponibles ahora
        </h2>
        {disponibles.carga.estado === 'cargando' && (
          <p className="m-0 text-rl-suave">Buscando equipos disponibles…</p>
        )}
        {disponibles.carga.estado === 'error' && (
          <ErrorConReintento
            mensaje={disponibles.carga.mensaje}
            reintentar={disponibles.recargar}
          />
        )}
        {disponibles.carga.estado === 'listo' && (
          <p className="m-0 text-rl-suave">{textoDisponibles(disponibles.carga.datos.length)}</p>
        )}
        <EnlaceBoton a="/disponibles" variante="secundario">
          Ver disponibles
        </EnlaceBoton>
      </section>
    </>
  );
}
