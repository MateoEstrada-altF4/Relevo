import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { pedir } from './api.ts';
import {
  Alerta,
  AreaTexto,
  Boton,
  Campo,
  ErrorConReintento,
  Titulo,
} from './components/Controles.tsx';
import EnlaceVolver from './components/EnlaceVolver.tsx';
import { Icono } from './components/Iconos.tsx';
import { URL_MIS_SOLICITUDES, URL_SOLICITUD_ENVIADA } from './enlacesSolicitudes.ts';
import { dosCifras, mayusculaInicial, nombreDe } from './formato.ts';
import type { EquipoDisponible } from './misPrestamos.ts';
import { hoyLocal, sumarDias } from './prestamos.ts';
import {
  codigoDeError,
  cuerpoSolicitudEquipo,
  LARGO_MAX_TEXTO,
  marcaDeEnviada,
  minimoDeHasta,
  problemaDeSolicitudEquipo,
} from './solicitudes.ts';
import type { Solicitud } from './solicitudes.ts';
import { useDisponibles } from './useDisponibles.ts';

// El equipo que llega en la dirección (?equipo=12, desde «Disponibles»). La dirección la puede
// escribir cualquiera: si no es un entero positivo, no se preselecciona nada.
function equipoDeLaUrl(valor: string | null): number | null {
  return valor !== null && /^[1-9]\d{0,9}$/.test(valor) ? Number(valor) : null;
}

// Solicitar equipo (boceto 38): elegir uno de los disponibles, las fechas y para qué se necesita.
// El formulario avisa de lo básico; quien decide es el servidor, que además comprueba que el equipo
// siga libre. Una solicitud en revisión NO aparta el equipo: hasta que el encargado la apruebe,
// otra persona puede pedirlo o llevárselo.
export default function SolicitarEquipo() {
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const hoy = hoyLocal();

  const { carga, recargar } = useDisponibles();
  const disponibles = carga.estado === 'listo' ? carga.datos : [];
  const [equipoId, setEquipoId] = useState<number | null>(equipoDeLaUrl(params.get('equipo')));
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(sumarDias(hoy, 1));
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Ya hay una solicitud igual en revisión: además del mensaje se ofrece ir a verla.
  const [duplicada, setDuplicada] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Si el equipo elegido ya no está libre (otra persona se adelantó, o la dirección traía uno que
  // no está), deja de estar elegido.
  const elegido = disponibles.find((equipo) => equipo.id === equipoId) ?? null;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const datos = { equipoId: elegido?.id ?? null, desde, hasta, motivo };
    const problema = problemaDeSolicitudEquipo(datos, hoy);
    if (problema !== null) {
      setError(problema);
      return;
    }
    setError(null);
    setDuplicada(false);
    setEnviando(true);
    const respuesta = await pedir<{ solicitud: Solicitud }>('/api/solicitudes', {
      metodo: 'POST',
      cuerpo: cuerpoSolicitudEquipo(datos),
    });
    if (respuesta.ok) {
      // La marca hace que la pantalla siguiente confirme lo pedido una sola vez.
      void navegar(URL_SOLICITUD_ENVIADA, {
        state: { enviada: marcaDeEnviada(respuesta.datos.solicitud) },
      });
      return;
    }
    setEnviando(false);
    setError(respuesta.error);
    // Si el equipo ya no está disponible (o ya no existe), la lista quedó vieja: se recarga para
    // que no siga ofreciéndolo.
    const codigo = codigoDeError(respuesta.cuerpo);
    setDuplicada(codigo === 'SOLICITUD_DUPLICADA');
    if (codigo === 'EQUIPO_NO_DISPONIBLE' || codigo === 'EQUIPO_NO_EXISTE') void recargar();
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <EnlaceVolver a="/disponibles" texto="Disponibles" />
        <Titulo>Solicitar equipo</Titulo>
      </header>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los equipos…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' && disponibles.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <Alerta mensaje={error} />
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            No hay equipos disponibles para solicitar ahora mismo. Vuelve a mirar más tarde.
          </p>
        </div>
      )}

      {carga.estado === 'listo' && disponibles.length > 0 && (
        <div className="flex flex-wrap items-start gap-5.5">
          <form
            onSubmit={(evento) => void enviar(evento)}
            className="flex min-w-0 flex-[3_1_400px] flex-col gap-5 rounded-[10px] border border-rl-linea bg-white p-[22px]"
          >
            <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
              <legend className="mb-1.5 text-[13.5px] font-semibold">Equipo</legend>
              <div className="flex flex-wrap gap-2.5">
                {disponibles.map((equipo) => (
                  <FichaEquipo
                    key={equipo.id}
                    equipo={equipo}
                    elegido={equipo.id === equipoId}
                    alElegir={() => setEquipoId(equipo.id)}
                  />
                ))}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Lo necesito desde"
                tipo="date"
                valor={desde}
                alCambiar={setDesde}
                requerido
                min={hoy}
              />
              <Campo
                etiqueta="Hasta"
                tipo="date"
                valor={hasta}
                alCambiar={setHasta}
                requerido
                min={minimoDeHasta(desde, hoy)}
                ayuda="Debe ser posterior a la fecha inicial."
              />
            </div>

            <AreaTexto
              etiqueta="Para qué lo necesitas"
              valor={motivo}
              alCambiar={setMotivo}
              placeholder="Ejemplo: presentación con clientes"
              maxLength={LARGO_MAX_TEXTO}
            />

            <Alerta mensaje={error} />
            {duplicada && (
              <Link
                to={URL_MIS_SOLICITUDES}
                className="self-start text-[14.5px] font-semibold text-acento hover:underline"
              >
                Ver mis solicitudes
              </Link>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {/* Desactivado mientras se envía: un doble clic no manda dos solicitudes. */}
              <Boton type="submit" disabled={enviando}>
                <Icono nombre="check" tamano={17} />
                {enviando ? 'Enviando…' : 'Enviar solicitud'}
              </Boton>
              <Link
                to="/disponibles"
                className="px-3 text-[14.5px] font-semibold text-acento hover:underline"
              >
                Cancelar
              </Link>
            </div>
          </form>

          <aside className="flex min-w-0 flex-[2_1_280px] flex-col gap-3 rounded-[10px] border border-rl-linea bg-white p-[22px]">
            <h2 className="m-0 font-display text-[22px] font-extrabold [font-stretch:112%]">
              Qué pasa después
            </h2>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {[
                'El encargado revisa tu solicitud',
                'Si la aprueba, coordina la entrega contigo',
                'La respuesta aparece en Mis solicitudes',
              ].map((paso) => (
                <li key={paso} className="flex items-start gap-2.5">
                  <span className="mt-0.5 text-rl-verde">
                    <Icono nombre="check" tamano={18} />
                  </span>
                  {paso}
                </li>
              ))}
            </ul>
            <p className="m-0 text-sm text-rl-suave">
              Pedir un equipo no lo aparta: hasta que se apruebe, sigue disponible para otras
              personas.
            </p>
          </aside>
        </div>
      )}
    </>
  );
}

// Una ficha por equipo, como las etiquetas del boceto: tipo arriba y número grande.
function FichaEquipo({
  equipo,
  elegido,
  alElegir,
}: {
  equipo: EquipoDisponible;
  elegido: boolean;
  alElegir: () => void;
}) {
  return (
    <button
      type="button"
      onClick={alElegir}
      aria-pressed={elegido}
      aria-label={nombreDe(equipo)}
      className={`flex w-[104px] flex-col items-center rounded-lg border-2 px-3 py-2.5 ${
        elegido ? 'border-acento bg-rl-celeste' : 'border-rl-linea bg-white hover:bg-rl-hover'
      }`}
    >
      <span className="font-datos text-[11.5px] tracking-[0.1em] text-rl-suave uppercase">
        {mayusculaInicial(equipo.tipo)}
      </span>
      <span className="font-display text-[34px] leading-none font-black text-acento [font-stretch:66%]">
        {dosCifras(equipo.numero)}
      </span>
    </button>
  );
}
