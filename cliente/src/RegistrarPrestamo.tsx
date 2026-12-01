import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import Comprobante from './components/Comprobante.tsx';
import { AreaTexto, Alerta, Boton, Campo, Titulo } from './components/Controles.tsx';
import { Icono } from './components/Iconos.tsx';
import { dosCifras, mayusculaInicial, nombreDe } from './formato.ts';
import { fechasIniciales, hoyLocal, sumarDias, ventanaSalida } from './prestamos.ts';
import type { Prestamo } from './prestamos.ts';
import type { Equipo } from './useEquipos.ts';
import type { UsuarioSesion } from './useSesion.ts';

const LARGO_MAX_NOMBRE = 100;
const LARGO_MAX_NOTA = 500;

type Carga = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'listo' };

interface Opciones {
  equipos: Respuesta<{ equipos: Equipo[] }>;
  nombres: Respuesta<{ personas: string[] }>;
}

// Los equipos que se pueden prestar y los nombres que ya existen, a la vez.
async function leerOpciones(signal?: AbortSignal): Promise<Opciones> {
  const [equipos, nombres] = await Promise.all([
    pedir<{ equipos: Equipo[] }>('/api/equipos?estado=disponible', { signal }),
    pedir<{ personas: string[] }>('/api/personas', { signal }),
  ]);
  return { equipos, nombres };
}

// Registrar un préstamo (boceto 07). Solo se ofrecen equipos disponibles, y "Recibe" sugiere
// los nombres que ya existen para no duplicar personas. El formulario avisa de lo básico; quien
// decide es el servidor, que también comprueba que el equipo siga libre al guardar.
export default function RegistrarPrestamo({ usuario }: { usuario: UsuarioSesion }) {
  const navegar = useNavigate();
  const hoy = hoyLocal();
  const ventana = ventanaSalida(hoy);
  const iniciales = fechasIniciales(hoy);

  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [disponibles, setDisponibles] = useState<Equipo[]>([]);
  const [personas, setPersonas] = useState<string[]>([]);
  const [equipoId, setEquipoId] = useState<number | null>(null);
  const [persona, setPersona] = useState('');
  const [salida, setSalida] = useState(iniciales.salida);
  const [prevista, setPrevista] = useState(iniciales.prevista);
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Aplica lo que llegó del servidor. Si el equipo elegido ya no está libre, se deselecciona.
  const aplicar = useCallback(({ equipos, nombres }: Opciones) => {
    if (!equipos.ok) {
      setCarga({ estado: 'error', mensaje: equipos.error });
      return;
    }
    setDisponibles(equipos.datos.equipos);
    setEquipoId((elegido) =>
      equipos.datos.equipos.some((equipo) => equipo.id === elegido) ? elegido : null,
    );
    // Sin sugerencias el formulario sigue funcionando: solo se escribe el nombre completo.
    if (nombres.ok) setPersonas(nombres.datos.personas);
    setCarga({ estado: 'listo' });
  }, []);

  // Al abrir la página se piden las opciones; si se cierra antes de que lleguen, se descartan.
  useEffect(() => {
    const control = new AbortController();
    void leerOpciones(control.signal).then((opciones) => {
      if (!control.signal.aborted) aplicar(opciones);
    });
    return () => control.abort();
  }, [aplicar]);

  const cargar = useCallback(async () => {
    aplicar(await leerOpciones());
  }, [aplicar]);

  const elegido = disponibles.find((equipo) => equipo.id === equipoId) ?? null;

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (elegido === null) {
      setError('Elige un equipo');
      return;
    }
    setError(null);
    setEnviando(true);
    const respuesta = await pedir<{ prestamo: Prestamo }>('/api/prestamos', {
      metodo: 'POST',
      cuerpo: {
        equipoId: elegido.id,
        persona,
        fechaSalida: salida,
        fechaPrevista: prevista,
        nota: nota.trim() === '' ? null : nota,
      },
    });
    if (respuesta.ok) {
      // La marca "registrado" hace que el detalle muestre primero la confirmación (boceto 09).
      void navegar(`/prestamos/${respuesta.datos.prestamo.id}`, { state: { registrado: true } });
      return;
    }
    setError(respuesta.error);
    setEnviando(false);
    // Si alguien se adelantó con el equipo, la lista de disponibles ya cambió.
    await cargar();
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <Link
          to="/prestamos"
          className="inline-flex min-h-7 items-center gap-1.5 self-start text-[13.5px] font-semibold text-rl-suave hover:underline"
        >
          <Icono nombre="atras" tamano={16} />
          Préstamos
        </Link>
        <Titulo>Registrar préstamo</Titulo>
      </header>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los equipos…</p>}

      {carga.estado === 'error' && (
        <div className="flex flex-col items-start gap-2">
          <Alerta mensaje={carga.mensaje} />
          <Boton variante="texto" onClick={() => void cargar()}>
            Reintentar
          </Boton>
        </div>
      )}

      {carga.estado === 'listo' && disponibles.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <Alerta mensaje={error} />
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            No hay equipos disponibles para prestar.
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
              <legend className="mb-1.5 text-[13.5px] font-semibold">Equipo disponible</legend>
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
              <span className="text-[13px] text-rl-suave">
                Solo aparecen los equipos sin préstamo abierto.
              </span>
            </fieldset>

            <Campo
              etiqueta="Recibe"
              tipo="text"
              valor={persona}
              alCambiar={setPersona}
              requerido
              maxLength={LARGO_MAX_NOMBRE}
              lista="personas-conocidas"
              ayuda="La persona que queda como responsable del equipo."
            />
            <datalist id="personas-conocidas">
              {personas.map((nombre) => (
                <option key={nombre} value={nombre} />
              ))}
            </datalist>

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Fecha de salida"
                tipo="date"
                valor={salida}
                alCambiar={setSalida}
                requerido
                min={ventana.min}
                max={ventana.max}
                ayuda="Hoy o hasta 7 días atrás."
              />
              <Campo
                etiqueta="Fecha prevista de devolución"
                tipo="date"
                valor={prevista}
                alCambiar={setPrevista}
                requerido
                min={salida ? sumarDias(salida, 1) : undefined}
                ayuda="Debe ser posterior a la salida."
              />
            </div>

            <AreaTexto
              etiqueta="Nota (opcional)"
              valor={nota}
              alCambiar={setNota}
              placeholder="Para qué se presta, accesorios incluidos"
              maxLength={LARGO_MAX_NOTA}
              requerido={false}
            />

            <Alerta mensaje={error} />

            <div className="flex flex-wrap items-center gap-3">
              {/* Desactivado mientras se envía: un doble clic no registra dos veces. */}
              <Boton type="submit" disabled={enviando}>
                <Icono nombre="check" tamano={17} />
                {enviando ? 'Registrando…' : 'Registrar préstamo'}
              </Boton>
              <Link
                to="/prestamos"
                className="px-3 text-[14.5px] font-semibold text-acento hover:underline"
              >
                Cancelar
              </Link>
            </div>
          </form>

          <aside className="flex min-w-0 flex-[2_1_280px] flex-col gap-2">
            <p className="m-0 font-datos text-[12px] tracking-[0.12em] text-rl-suave uppercase">
              Vista previa
            </p>
            <Comprobante
              id={null}
              equipo={elegido ? nombreDe(elegido) : ''}
              persona={persona}
              entrega={usuario.nombre}
              fechaSalida={salida}
              fechaPrevista={prevista}
            />
          </aside>
        </div>
      )}
    </>
  );
}

// Una ficha por equipo disponible, como las etiquetas del boceto: tipo arriba, número grande.
function FichaEquipo({
  equipo,
  elegido,
  alElegir,
}: {
  equipo: Equipo;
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
