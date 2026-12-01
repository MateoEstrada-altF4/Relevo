import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { useCarga } from './useCarga.ts';
import Comprobante from './components/Comprobante.tsx';
import {
  AreaTexto,
  Alerta,
  Boton,
  Campo,
  Titulo,
  ErrorConReintento,
} from './components/Controles.tsx';
import EnlaceVolver from './components/EnlaceVolver.tsx';
import { Icono } from './components/Iconos.tsx';
import VentanaConflicto from './components/VentanaConflicto.tsx';
import { dosCifras, mayusculaInicial, nombreDe } from './formato.ts';
import {
  DIAS_ATRAS_SALIDA,
  fechasIniciales,
  hoyLocal,
  LARGO_MAX_NOMBRE,
  leerConflicto,
  LARGO_MAX_NOTA,
  listaVieja,
  sumarDias,
  ventanaSalida,
} from './prestamos.ts';
import type { ConflictoPrestamo, Prestamo } from './prestamos.ts';
import type { Equipo } from './useEquipos.ts';
import type { UsuarioSesion } from './useSesion.ts';

interface Opciones {
  equipos: Equipo[];
  personas: string[];
}

// Los equipos que se pueden prestar y los nombres que ya existen, a la vez. Sin sugerencias el
// formulario sigue funcionando (solo se escribe el nombre completo), así que ese fallo no cuenta.
async function leerOpciones(signal: AbortSignal): Promise<Respuesta<Opciones>> {
  const [equipos, nombres] = await Promise.all([
    pedir<{ equipos: Equipo[] }>('/api/equipos?estado=disponible', { signal }),
    pedir<{ personas: string[] }>('/api/personas', { signal }),
  ]);
  if (!equipos.ok) return equipos;
  return {
    ok: true,
    datos: { equipos: equipos.datos.equipos, personas: nombres.ok ? nombres.datos.personas : [] },
  };
}

// Registrar un préstamo (boceto 07). Solo se ofrecen equipos disponibles, y "Recibe" sugiere
// los nombres que ya existen para no duplicar personas. El formulario avisa de lo básico; quien
// decide es el servidor, que también comprueba que el equipo siga libre al guardar.
export default function RegistrarPrestamo({ usuario }: { usuario: UsuarioSesion }) {
  const navegar = useNavigate();
  const hoy = hoyLocal();
  const ventana = ventanaSalida(hoy);
  const iniciales = fechasIniciales(hoy);

  const { carga, recargar: cargar } = useCarga(leerOpciones);
  const disponibles = carga.estado === 'listo' ? carga.datos.equipos : [];
  const personas = carga.estado === 'listo' ? carga.datos.personas : [];
  const [equipoId, setEquipoId] = useState<number | null>(null);
  const [persona, setPersona] = useState('');
  const [salida, setSalida] = useState(iniciales.salida);
  const [prevista, setPrevista] = useState(iniciales.prevista);
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Alguien registró el mismo equipo justo antes (boceto 08). Guarda el nombre del equipo y lo
  // que se escribió en "Recibe" en el momento de enviar: al recargar la lista, ese equipo ya no
  // está y "elegido" pasa a null.
  const [choque, setChoque] = useState<{
    conflicto: ConflictoPrestamo;
    equipo: string;
    intento: string;
    listaActualizada: boolean;
  } | null>(null);

  // Si el equipo elegido ya no está libre (otra persona se adelantó), deja de estar elegido.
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
    const conflicto = leerConflicto(respuesta.cuerpo);
    if (conflicto) {
      const equipo = nombreDe(elegido);
      const intento = persona.trim();
      // Primero se recarga la lista: la ventana dice que ya está actualizada, y tiene que ser verdad.
      const listaActualizada = await cargar();
      setEnviando(false);
      setChoque({ conflicto, equipo, intento, listaActualizada });
      return;
    }
    // Sin conflicto, el error se muestra enseguida. La lista solo se recarga si quedó vieja
    // (el equipo pasó a mantenimiento o baja, o se borró); y sin esperarla, para que el mensaje
    // no dependa de que la recarga salga bien. Un dato mal escrito no toca la lista.
    setEnviando(false);
    setError(respuesta.error);
    if (listaVieja(respuesta.estado, respuesta.cuerpo)) void cargar();
  }

  // "Elegir otro equipo" (o cerrar la ventana): el nombre, las fechas y la nota se quedan.
  function elegirOtro() {
    setChoque(null);
    setEquipoId(null);
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <EnlaceVolver a="/prestamos" texto="Préstamos" />
        <Titulo>Registrar préstamo</Titulo>
      </header>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los equipos…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={cargar} />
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
                ayuda={`Hoy o hasta ${DIAS_ATRAS_SALIDA} días atrás.`}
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
            <p className="m-0 flex items-start gap-2.5 rounded-[10px] bg-rl-celeste/60 px-4 py-3 text-sm">
              <span className="mt-0.5 flex-none">
                <Icono nombre="reloj" tamano={18} />
              </span>
              El equipo se reserva cuando confirmas. Si alguien se te adelanta, te lo diremos sin
              guardar nada.
            </p>
          </aside>
        </div>
      )}

      {choque && (
        <VentanaConflicto
          equipo={choque.equipo}
          conflicto={choque.conflicto}
          intento={choque.intento}
          listaActualizada={choque.listaActualizada}
          alVerPrestamo={() => void navegar(`/prestamos/${choque.conflicto.prestamoId}`)}
          alCerrar={elegirOtro}
        />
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
