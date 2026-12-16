import { useState } from 'react';
import { Alerta, Boton, Campo, ErrorConReintento, Titulo } from './components/Controles.tsx';
import { Icono } from './components/Iconos.tsx';
import Paginacion from './components/Paginacion.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import {
  detalleDeEjecucion,
  diaDeEjecucion,
  duracionTexto,
  lineasDeEjecucion,
  problemaDeProgramacion,
  textoProximaRevision,
  titularDeEjecucion,
} from './revision.ts';
import type { ConfiguracionRevision, Ejecucion } from './revision.ts';
import { useRevision } from './useRevision.ts';

const TONO_LINEA = {
  ok: 'text-[#3ddc84]',
  aviso: 'text-[#ffb067]',
  error: 'text-[#ff8f70]',
} as const;

// Revisión diaria del administrador (boceto 28): cuándo corre, qué encontró la última vez y cómo
// le ha ido. La hora y la zona se guardan en la base y el reloj del servidor las lee cada minuto,
// así que un cambio rige desde el minuto siguiente. «Ejecutar ahora» es la misma revisión a mano.
export default function Revision() {
  const [pagina, setPagina] = useState(1);
  const { carga, recargar, guardar, ejecutarAhora } = useRevision(pagina);
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState<{ mensaje: string; error: boolean } | null>(null);
  // Se levanta aquí porque Programacion se vuelve a montar (key) cuando el servidor devuelve la
  // configuración guardada, y así se muestran los valores canónicos sin perder el aviso.
  const [guardado, setGuardado] = useState(false);

  async function ejecutar() {
    setEjecutando(true);
    setResultado(null);
    const error = await ejecutarAhora();
    setResultado(
      error === null
        ? { mensaje: 'Revisión ejecutada. La última corrida está abajo.', error: false }
        : { mensaje: error, error: true },
    );
    setEjecutando(false);
  }

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Titulo>Revisión diaria</Titulo>
          <p className="m-0 max-w-[62ch] text-rl-suave">
            Busca vencidos y mantenimientos sin que nadie la active. El servidor debe estar
            encendido.
          </p>
        </div>
        {carga.estado === 'listo' && (
          <Boton variante="secundario" onClick={() => void ejecutar()} disabled={ejecutando}>
            <Icono nombre="reloj" tamano={17} />
            {ejecutando ? 'Ejecutando…' : 'Ejecutar ahora'}
          </Boton>
        )}
      </header>

      {resultado !== null &&
        (resultado.error ? (
          <Alerta mensaje={resultado.mensaje} />
        ) : (
          <p
            role="status"
            className="m-0 rounded-lg border border-rl-linea bg-rl-verde px-3 py-2.5 text-sm"
          >
            {resultado.mensaje}
          </p>
        ))}

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando la revisión…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' && (
        <>
          <div className="flex flex-wrap items-start gap-5.5">
            <UltimaEjecucion ejecucion={carga.datos.ultima} />
            <Programacion
              key={carga.datos.configuracion.actualizadoEn}
              configuracion={carga.datos.configuracion}
              guardado={guardado}
              alEditar={() => setGuardado(false)}
              alGuardar={async (hora, zona) => {
                const error = await guardar(hora, zona);
                setGuardado(error === null);
                return error;
              }}
            />
          </div>

          <section className="flex flex-col gap-3.5">
            <h2 className="m-0 font-display text-2xl font-extrabold tracking-tight [font-stretch:125%]">
              Ejecuciones anteriores
            </h2>
            {carga.datos.ejecuciones.total === 0 ? (
              <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
                Todavía no ha corrido ninguna revisión.
              </p>
            ) : (
              <>
                <Tabla
                  columnas={['Fecha', 'Avisos nuevos', 'Resultado', 'Detalle']}
                  densidad="amplia"
                  anchoMinimo="min-w-[700px]"
                >
                  {carga.datos.ejecuciones.ejecuciones.map((e) => (
                    <tr key={e.id} className="border-b border-rl-linea last:border-b-0">
                      <Celda className="font-datos text-[13px] whitespace-nowrap">
                        {diaDeEjecucion(e.iniciadoEn)}
                      </Celda>
                      <Celda>{e.estado === 'fallida' ? '—' : e.avisosCreados}</Celda>
                      <Celda>
                        <Resultado estado={e.estado} />
                      </Celda>
                      <Celda className="text-sm">{detalleDeEjecucion(e)}</Celda>
                    </tr>
                  ))}
                </Tabla>
                <Paginacion
                  pagina={carga.datos.ejecuciones.pagina}
                  paginas={carga.datos.ejecuciones.paginas}
                  alIr={setPagina}
                />
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Resultado({ estado }: { estado: Ejecucion['estado'] }) {
  if (estado === 'correcta') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rl-verde px-2.5 py-1 text-[12.5px] leading-tight font-semibold">
        <span aria-hidden="true" className="text-[10px]">
          ●
        </span>
        Correcta
      </span>
    );
  }
  if (estado === 'fallida') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ffd9c9] px-2.5 py-1 text-[12.5px] leading-tight font-semibold text-rl-peligro">
        <span aria-hidden="true">▲</span>
        Falló
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-rl-arena px-2.5 py-1 text-[12.5px] leading-tight font-semibold">
      <span aria-hidden="true" className="text-[10px]">
        ◆
      </span>
      En curso
    </span>
  );
}

// La tarjeta oscura del boceto: el «registro» de la última corrida.
function UltimaEjecucion({ ejecucion }: { ejecucion: Ejecucion | null }) {
  return (
    <section
      aria-label="Última ejecución"
      className="min-w-0 flex-[3_1_460px] rounded-2xl bg-[#1b1b1b] p-6 font-datos text-[14px] text-white"
    >
      {ejecucion === null ? (
        <p className="m-0 text-white/70">Todavía no ha corrido ninguna revisión.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3.5">
            <strong>{titularDeEjecucion(ejecucion)}</strong>
            <span className={ejecucion.estado === 'fallida' ? TONO_LINEA.error : TONO_LINEA.ok}>
              {ejecucion.estado === 'correcta' && `Correcta en ${duracionTexto(ejecucion) ?? '—'}`}
              {ejecucion.estado === 'fallida' && 'Falló'}
              {ejecucion.estado === 'en_curso' && 'En curso'}
            </span>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {lineasDeEjecucion(ejecucion).map((linea, i) => (
              <li
                key={i}
                className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-white/10 py-3 last:border-b-0"
              >
                <span>
                  <span className="mr-4 text-[#7fd1f5]">{linea.hora}</span>
                  {linea.texto}
                </span>
                <strong className={TONO_LINEA[linea.tono]}>{linea.marca}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// El cuadro «Programación»: hora y zona horaria, con su próxima ejecución.
function Programacion({
  configuracion,
  guardado,
  alEditar,
  alGuardar,
}: {
  configuracion: ConfiguracionRevision;
  guardado: boolean;
  alEditar: () => void;
  alGuardar: (hora: string, zona: string) => Promise<string | null>;
}) {
  const [hora, setHora] = useState(configuracion.hora);
  const [zona, setZona] = useState(configuracion.zonaHoraria);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const problema = problemaDeProgramacion(hora, zona);
  const sinCambios = hora === configuracion.hora && zona.trim() === configuracion.zonaHoraria;

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    alEditar();
    if (problema !== null) {
      setError(problema);
      return;
    }
    setError(null);
    setGuardando(true);
    const resultado = await alGuardar(hora, zona.trim());
    setGuardando(false);
    if (resultado !== null) setError(resultado);
  }

  return (
    <section
      aria-label="Programación"
      className="min-w-0 max-w-[420px] flex-[1_1_300px] rounded-2xl border border-rl-linea bg-white p-6"
    >
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4" noValidate>
        <h2 className="m-0 font-display text-2xl font-extrabold tracking-tight [font-stretch:125%]">
          Programación
        </h2>
        <Campo
          etiqueta="Hora"
          tipo="text"
          valor={hora}
          alCambiar={(valor) => {
            setHora(valor);
            alEditar();
          }}
          placeholder="06:00"
          maxLength={5}
          autoComplete="off"
          ayuda="Formato HH:MM, de 00:00 a 23:59."
        />
        <Campo
          etiqueta="Zona horaria"
          tipo="text"
          valor={zona}
          alCambiar={(valor) => {
            setZona(valor);
            alEditar();
          }}
          maxLength={50}
          autoComplete="off"
          ayuda="Nombre IANA, por ejemplo America/Guatemala."
        />
        {problema === null && (
          <p className="m-0 flex items-center gap-2 rounded-lg bg-rl-celeste px-3 py-2.5 text-[14px] text-rl-teal">
            <Icono nombre="reloj" tamano={17} />
            Próxima revisión: {textoProximaRevision(new Date(), hora, zona.trim())}.
          </p>
        )}
        <Alerta mensaje={error} />
        {guardado && (
          <p role="status" className="m-0 text-sm font-semibold">
            Programación guardada. Rige desde el minuto siguiente.
          </p>
        )}
        <div>
          <Boton type="submit" disabled={guardando || sinCambios}>
            {guardando ? 'Guardando…' : 'Guardar cambios'}
          </Boton>
        </div>
      </form>
    </section>
  );
}
