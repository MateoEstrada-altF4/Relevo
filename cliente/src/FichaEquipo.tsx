import { Link, useParams } from 'react-router';
import AccionesMantenimiento from './components/AccionesMantenimiento.tsx';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import EnlaceVolver from './components/EnlaceVolver.tsx';
import PildoraEstado from './components/PildoraEstado.tsx';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import {
  estadoMantenimiento,
  lineaDeTiempo,
  prestamoActual,
  textoFaltaMantenimiento,
  textoPrestamoActual,
} from './ficha.ts';
import { fechaCorta, nombreDe } from './formato.ts';
import { hoyLocal } from './prestamos.ts';
import { useFichaEquipo } from './useFichaEquipo.ts';

const COLORES_AVATAR = ['bg-[#1b7cf5] text-white', 'bg-[#e8cf94]', 'bg-[#d9d2f2]', 'bg-rl-verde'];

// La ficha de un equipo (boceto 15), para el encargado (desde Inventario) y el administrador
// (desde Equipos): quién lo tiene ahora, su mantenimiento y quién lo ha tenido. `volverA` es la
// sección de la que se llegó.
export default function FichaEquipo({
  volverA,
  etiquetaVolver,
}: {
  volverA: string;
  etiquetaVolver: string;
}) {
  const parametros = useParams();
  const id = Number(parametros.id);
  const valido = Number.isInteger(id) && id > 0 && String(id) === parametros.id;
  // Con un id que no es un número posible no se pide nada al servidor. El `key` hace que al pasar
  // de un equipo a otro la ficha empiece de cero (con «cargando»), sin mostrar el anterior.
  return valido ? (
    <FichaCargada key={id} id={id} volverA={volverA} etiquetaVolver={etiquetaVolver} />
  ) : (
    <NoEncontrado volverA={volverA} etiquetaVolver={etiquetaVolver} />
  );
}

function NoEncontrado({ volverA, etiquetaVolver }: { volverA: string; etiquetaVolver: string }) {
  return (
    <>
      <header className="flex flex-col gap-1">
        <EnlaceVolver a={volverA} texto={etiquetaVolver} />
        <Titulo>Equipo no encontrado</Titulo>
      </header>
      <p className="m-0 text-rl-suave">Ese equipo no existe. Vuelve a la lista y elige otro.</p>
    </>
  );
}

function FichaCargada({
  id,
  volverA,
  etiquetaVolver,
}: {
  id: number;
  volverA: string;
  etiquetaVolver: string;
}) {
  const { carga, recargar, enviarAMantenimiento, registrarMantenimiento } = useFichaEquipo(id);
  const volver = <EnlaceVolver a={volverA} texto={etiquetaVolver} />;

  if (carga.estado === 'error' && carga.mensaje === 'El equipo no existe') {
    return <NoEncontrado volverA={volverA} etiquetaVolver={etiquetaVolver} />;
  }
  if (carga.estado === 'cargando') {
    return (
      <>
        <header className="flex flex-col gap-1">{volver}</header>
        <p className="m-0 text-rl-suave">Cargando el equipo…</p>
      </>
    );
  }
  if (carga.estado === 'error') {
    return (
      <>
        <header className="flex flex-col gap-1">{volver}</header>
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      </>
    );
  }

  const { equipo, prestamos, mantenimientos } = carga.datos;
  const hoy = hoyLocal();
  const actual = prestamoActual(prestamos);
  const prestamo = actual === null ? null : prestamos[actual];
  const mant = estadoMantenimiento(equipo, hoy);
  const falta = textoFaltaMantenimiento(equipo.proximoMantenimiento, hoy);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          {volver}
          <Titulo>{nombreDe(equipo)}</Titulo>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <PildoraEstado estado={equipo.estado} />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rl-linea bg-white px-2.5 py-1 text-[12.5px] leading-tight font-semibold">
            <span aria-hidden="true">{mant.alDia ? '✓' : '!'}</span>
            {mant.texto}
          </span>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-5.5">
        <div className="w-full max-w-[300px] flex-[1_1_240px]">
          <TarjetaEquipo
            tipo={equipo.tipo}
            numero={equipo.numero}
            estado={equipo.estado}
            ultimoMantenimiento={equipo.ultimoMantenimiento}
            proximoMantenimiento={equipo.proximoMantenimiento}
            tieneHistorial={equipo.tieneHistorial}
          />
        </div>

        <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-4.5">
          <section
            aria-label="Préstamo actual"
            className="flex flex-col gap-3.5 rounded-[10px] border border-rl-linea bg-white p-6"
          >
            <h2 className="m-0 font-display text-2xl font-extrabold tracking-tight [font-stretch:125%]">
              Préstamo actual
            </h2>
            {prestamo === null ? (
              <p className="m-0 text-rl-suave">
                {equipo.estado === 'de_baja'
                  ? 'Está de baja: ya no se presta.'
                  : 'No está prestado en este momento.'}
              </p>
            ) : (
              <>
                <p className="m-0">{textoPrestamoActual(prestamo, hoy)}</p>
                <div>
                  <Link
                    to={`/prestamos/${prestamo.id}`}
                    className="inline-flex min-h-11 items-center justify-center rounded-lg border border-acento bg-white px-[18px] text-[14.5px] font-semibold text-acento hover:bg-rl-hover"
                  >
                    Ver préstamo
                  </Link>
                </div>
              </>
            )}
          </section>

          <section
            aria-label="Próximo mantenimiento"
            className="flex flex-col gap-3.5 rounded-[10px] border border-rl-linea bg-white p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="m-0 font-display text-xl font-extrabold tracking-tight [font-stretch:125%]">
                  Próximo mantenimiento
                </h2>
                <strong className="font-display text-[28px] leading-tight [font-stretch:66%]">
                  {equipo.proximoMantenimiento
                    ? fechaCorta(equipo.proximoMantenimiento)
                    : 'Sin programar'}
                </strong>
                {falta && <span className="text-rl-suave">{falta}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3.5">
                <AccionesMantenimiento
                  equipo={equipo}
                  alEnviar={enviarAMantenimiento}
                  alRegistrar={(_id, datos) => registrarMantenimiento(datos)}
                />
              </div>
            </div>
            {mantenimientos.length === 0 ? (
              <p className="m-0 text-rl-suave">Todavía no tiene mantenimientos.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {mantenimientos.slice(0, 5).map((m) => (
                  <li key={m.id} className="flex flex-wrap gap-x-5">
                    <span className="w-20 font-datos text-[13px] text-rl-suave">
                      {fechaCorta(m.fecha, false)}
                    </span>
                    <span>
                      {m.descripcion}. {m.registradoPor}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <section
        aria-label="Quién lo ha tenido"
        className="flex flex-col gap-5 rounded-[10px] border border-rl-linea bg-white p-6"
      >
        <h2 className="m-0 font-display text-2xl font-extrabold tracking-tight [font-stretch:125%]">
          Quién lo ha tenido
        </h2>
        {prestamos.length === 0 ? (
          <p className="m-0 text-rl-suave">Todavía nadie lo ha tenido.</p>
        ) : (
          <ol className="m-0 flex list-none flex-wrap gap-x-6 gap-y-5 p-0">
            {lineaDeTiempo(prestamos, hoy).map((paso, i) => (
              <li
                key={paso.id}
                className="flex min-w-[140px] flex-col items-center gap-1 text-center"
              >
                <span
                  aria-hidden="true"
                  className={`flex size-[52px] items-center justify-center rounded-full font-bold ${COLORES_AVATAR[i % COLORES_AVATAR.length]}`}
                >
                  {paso.iniciales}
                </span>
                <strong>{paso.persona}</strong>
                <span className="text-sm text-rl-suave">{paso.rango}</span>
                <span className="text-sm text-rl-suave">{paso.estado}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
