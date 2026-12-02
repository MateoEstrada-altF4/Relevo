import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { pedir } from './api.ts';
import Comprobante from './components/Comprobante.tsx';
import { Alerta, Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import DialogoCorregir from './components/DialogoCorregir.tsx';
import DialogoDevolver from './components/DialogoDevolver.tsx';
import DialogoEliminarPrestamo from './components/DialogoEliminarPrestamo.tsx';
import EnlaceVolver from './components/EnlaceVolver.tsx';
import { Icono } from './components/Iconos.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import { dosCifras, fechaCorta, mayusculaInicial, nombreDe } from './formato.ts';
import {
  busquedaDeLista,
  comprobante,
  estadoDe,
  hoyLocal,
  textoEstado,
  urlPrestamo,
} from './prestamos.ts';
import type { CorreccionPrestamo, DevolucionPrestamo, Prestamo } from './prestamos.ts';
import { useCarga } from './useCarga.ts';
import { useMarcaDeNavegacion } from './useMarcaDeNavegacion.ts';

const esVerdadero = (valor: unknown): valor is true => valor === true;

function leerPrestamo(id: string, signal: AbortSignal) {
  return pedir<{ prestamo: Prestamo }>(urlPrestamo(id), { signal });
}

// Detalle de un préstamo (boceto 11, sin historial ni avisos todavía). Justo después de
// registrarlo llega con la marca "registrado" y muestra primero la confirmación (boceto 09).
// Registrar la devolución y eliminar (por error, con motivo) vuelven a la lista con un aviso en la
// marca de navegación, igual que "registrado" en el sentido contrario.
//
// La ruta /prestamos/:id reutiliza el mismo componente al pasar de un préstamo a otro, así que
// una respuesta que llegue tarde (la corrección o el "Reintentar" del préstamo anterior)
// pintaría el préstamo equivocado. Con key={id}, React desmonta el detalle viejo y monta uno
// nuevo: lo que llegue para el anterior cae en un componente que ya no existe.
export default function DetallePrestamo() {
  const { id = '' } = useParams();
  return <Detalle key={id} id={id} />;
}

function Detalle({ id }: { id: string }) {
  const navegar = useNavigate();
  // A la lista se vuelve con la vista desde la que se abrió este préstamo (si vino de ella).
  const aLista = `/prestamos${busquedaDeLista(useLocation().state)}`;
  // Justo después de registrar llega la marca "registrado": se ve la confirmación una sola vez.
  const [registrado, descartarRegistrado] = useMarcaDeNavegacion('registrado', esVerdadero);
  const recienRegistrado = registrado === true;
  const leer = useCallback((signal: AbortSignal) => leerPrestamo(id, signal), [id]);
  const { carga, recargar, poner } = useCarga(leer);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [devolviendo, setDevolviendo] = useState(false);
  // Lo que pasó al intentar eliminar cuando la ventana ya no tiene sentido (ver eliminar()).
  const [aviso, setAviso] = useState<string | null>(null);

  async function corregir(cambios: CorreccionPrestamo): Promise<string | null> {
    const respuesta = await pedir<{ prestamo: Prestamo }>(urlPrestamo(id), {
      metodo: 'PATCH',
      cuerpo: cambios,
    });
    if (!respuesta.ok) return respuesta.error;
    setCorrigiendo(false);
    poner(respuesta.datos);
    return null;
  }

  // Devolver: solo se llega aquí con un préstamo abierto. Mismo reparto que al eliminar:
  //   - bien: se vuelve a la lista con un aviso;
  //   - 404: otra persona lo eliminó; se vuelve a la lista;
  //   - 409: ya lo devolvieron; se cierra la ventana (su botón solo podría fallar otra vez), se
  //     recarga el detalle y el motivo queda como aviso en la página;
  //   - cualquier otro error se queda en la ventana para poder reintentar.
  async function devolver(prestamo: Prestamo, devolucion: DevolucionPrestamo) {
    const respuesta = await pedir<{ prestamo: Prestamo }>(`${urlPrestamo(id)}/devolucion`, {
      metodo: 'POST',
      cuerpo: devolucion,
    });
    if (!respuesta.ok) {
      if (respuesta.estado === 404) {
        void navegar(aLista);
      } else if (respuesta.estado === 409) {
        setDevolviendo(false);
        setAviso(respuesta.error);
        void recargar();
      }
      return respuesta.error;
    }
    const devuelto = `${comprobante(prestamo.id)} · ${nombreDe(prestamo.equipo)}`;
    void navegar(aLista, { state: { devuelto } });
    return null;
  }

  // Eliminar: solo se llega aquí con un préstamo abierto. Si sale bien, se vuelve a la lista con
  // un aviso. Si el servidor lo rechaza, la pantalla se pone al día con lo que pasó:
  //   - 404: otra persona ya lo eliminó; no hay nada que mostrar, se vuelve a la lista.
  //   - 409: ya se devolvió; se cierra la ventana (su botón solo podría fallar otra vez), se
  //     recarga el detalle, que deja de ofrecer "Eliminar por error", y el motivo queda como
  //     aviso en la página.
  // Cualquier otro error se queda en la ventana para poder reintentar.
  async function eliminar(prestamo: Prestamo, motivo: string): Promise<string | null> {
    const respuesta = await pedir<{ eliminado: boolean }>(urlPrestamo(id), {
      metodo: 'DELETE',
      cuerpo: { motivo },
    });
    if (!respuesta.ok) {
      if (respuesta.estado === 404) {
        void navegar(aLista);
      } else if (respuesta.estado === 409) {
        setEliminando(false);
        setAviso(respuesta.error);
        void recargar();
      }
      return respuesta.error;
    }
    const eliminado = `${comprobante(prestamo.id)} · ${nombreDe(prestamo.equipo)}`;
    void navegar(aLista, { state: { eliminado } });
    return null;
  }

  const volver = <EnlaceVolver a={aLista} texto="Préstamos" />;

  if (carga.estado === 'cargando') {
    return (
      <>
        <header className="flex flex-col gap-1">{volver}</header>
        <p className="m-0 text-rl-suave">Cargando el préstamo…</p>
      </>
    );
  }

  if (carga.estado === 'error') {
    return (
      <>
        <header className="flex flex-col gap-1">
          {volver}
          <Titulo>Préstamo</Titulo>
        </header>
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      </>
    );
  }

  const { prestamo } = carga.datos;
  const estado = estadoDe(prestamo, hoyLocal());
  const abierto = prestamo.fechaDevolucion === null;

  if (recienRegistrado) {
    return <Confirmacion prestamo={prestamo} alVer={descartarRegistrado} />;
  }

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          {volver}
          <Titulo>Préstamo {comprobante(prestamo.id)}</Titulo>
        </div>
        <PildoraPrestamo estado={estado} />
      </header>

      <Alerta mensaje={aviso} />

      <div className="flex flex-wrap items-start gap-5.5">
        <section
          aria-label="Equipo"
          className="flex min-w-0 flex-[1_1_220px] flex-col overflow-hidden rounded-[10px] border border-rl-linea bg-white"
        >
          <p className="m-0 pt-4 text-center font-datos text-[13px] tracking-[0.14em] text-rl-suave uppercase">
            {mayusculaInicial(prestamo.equipo.tipo)}
          </p>
          <p className="m-0 pb-4 text-center font-display text-[110px] leading-none font-black text-acento [font-stretch:66%]">
            {dosCifras(prestamo.equipo.numero)}
          </p>
          <p
            className={`m-0 px-4 py-3 ${estado.tipo === 'tarde' ? 'bg-rl-aviso' : 'bg-rl-celeste'}`}
          >
            <strong className="block">{prestamo.persona}</strong>
            <span className="text-[13.5px]">{textoEstado(estado)}</span>
          </p>
        </section>

        <div className="flex min-w-0 flex-[3_1_440px] flex-col gap-4">
          <section className="flex flex-col gap-4 rounded-[10px] border border-rl-linea bg-white p-[22px]">
            <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
              <Dato titulo="Responsable">{prestamo.persona}</Dato>
              <Dato titulo="Fecha de salida">{fechaCorta(prestamo.fechaSalida)}</Dato>
              <Dato titulo="Fecha prevista">{fechaCorta(prestamo.fechaPrevista)}</Dato>
              <Dato titulo="Devolución real">
                {prestamo.fechaDevolucion ? fechaCorta(prestamo.fechaDevolucion) : 'Sin registrar'}
              </Dato>
            </dl>
            {abierto && (
              <div className="flex flex-wrap gap-3 border-t border-rl-linea pt-4">
                <Boton onClick={() => setDevolviendo(true)}>
                  <Icono nombre="check" tamano={17} />
                  Registrar devolución
                </Boton>
                <Boton variante="texto" onClick={() => setCorrigiendo(true)}>
                  <Icono nombre="lapiz" tamano={17} />
                  Corregir fecha o nota
                </Boton>
                <Boton variante="peligro" onClick={() => setEliminando(true)}>
                  <Icono nombre="papelera" tamano={17} />
                  Eliminar por error
                </Boton>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2 rounded-[10px] border border-rl-linea bg-white p-[22px]">
            <Dato titulo="Nota">{prestamo.nota ?? 'Sin nota'}</Dato>
            {!abierto && (
              <Dato titulo="Observaciones de la devolución">
                {prestamo.observacionesDevolucion ?? 'Sin observaciones'}
              </Dato>
            )}
            <p className="m-0 text-[13.5px] text-rl-suave">
              Registrado por {prestamo.registradoPor} · {nombreDe(prestamo.equipo)}
              {prestamo.devolucionRegistradaPor !== null &&
                ` · Devolución registrada por ${prestamo.devolucionRegistradaPor}`}
            </p>
          </section>
        </div>
      </div>

      {corrigiendo && (
        <DialogoCorregir
          prestamo={prestamo}
          alEnviar={corregir}
          alCerrar={() => setCorrigiendo(false)}
        />
      )}

      {devolviendo && (
        <DialogoDevolver
          prestamo={prestamo}
          alEnviar={(devolucion) => devolver(prestamo, devolucion)}
          alCerrar={() => setDevolviendo(false)}
        />
      )}

      {eliminando && (
        <DialogoEliminarPrestamo
          prestamo={prestamo}
          alEnviar={(motivo) => eliminar(prestamo, motivo)}
          alCerrar={() => setEliminando(false)}
        />
      )}
    </>
  );
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="font-datos text-[11.5px] tracking-[0.1em] text-rl-suave uppercase">
        {titulo}
      </dt>
      <dd className="m-0 mt-0.5 font-semibold">{children}</dd>
    </div>
  );
}

// Confirmación al registrar (boceto 09). "Ver préstamo" quita la marca y deja el detalle; al
// recargar la página también se ve el detalle.
function Confirmacion({ prestamo, alVer }: { prestamo: Prestamo; alVer: () => void }) {
  const equipo = nombreDe(prestamo.equipo);
  return (
    <div className="flex flex-wrap items-center gap-x-12 gap-y-8 py-6">
      <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
        <Titulo>Préstamo registrado</Titulo>
        <p className="m-0 text-[17px]">
          {prestamo.persona} es ahora responsable de {equipo} hasta el{' '}
          {fechaCorta(prestamo.fechaPrevista)}.
        </p>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          <li className="flex items-center gap-2">
            <span className="text-emerald-700">
              <Icono nombre="check" tamano={17} />
            </span>
            {equipo} ya no aparece como disponible
          </li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Boton onClick={alVer}>Ver préstamo</Boton>
          <Link
            to="/prestamos/nuevo"
            className="inline-flex min-h-11 items-center rounded-lg border border-acento px-[18px] text-[14.5px] font-semibold text-acento hover:bg-rl-hover"
          >
            Registrar otro
          </Link>
          <Link
            to="/prestamos"
            className="px-3 text-[14.5px] font-semibold text-acento hover:underline"
          >
            Volver a préstamos
          </Link>
        </div>
      </div>
      <div className="min-w-0 flex-[1_1_320px]">
        <Comprobante
          id={prestamo.id}
          equipo={equipo}
          persona={prestamo.persona}
          entrega={prestamo.registradoPor}
          fechaSalida={prestamo.fechaSalida}
          fechaPrevista={prestamo.fechaPrevista}
        />
      </div>
    </div>
  );
}
