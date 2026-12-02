import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import Buscador from './components/Buscador.tsx';
import { Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import FiltrosPrestamos from './components/FiltrosPrestamos.tsx';
import { Icono } from './components/Iconos.tsx';
import Paginacion from './components/Paginacion.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import { fechaCorta, nombreDe } from './formato.ts';
import { estadoDe, hoyLocal, parametrosDeVista, vistaDesdeUrl } from './prestamos.ts';
import type { FiltroEstado, VistaLista } from './prestamos.ts';
import { useMarcaDeNavegacion } from './useMarcaDeNavegacion.ts';
import { usePrestamos } from './usePrestamos.ts';

const esTexto = (valor: unknown): valor is string => typeof valor === 'string';

// Lo que se dice cuando no hay nada que mostrar, según lo que se pidió.
function textoVacio(vista: VistaLista): string {
  if (vista.q !== '') return `Sin resultados para “${vista.q}”`;
  const porEstado: Record<FiltroEstado, string> = {
    todos: 'Todavía no hay préstamos. Registra el primero con «Registrar préstamo».',
    activos: 'No hay préstamos activos.',
    vencidos: 'No hay préstamos vencidos.',
    devueltos: 'Todavía no hay préstamos devueltos.',
  };
  return porEstado[vista.estado];
}

// Cuánto espera el buscador después de la última tecla antes de pedir (no una petición por tecla).
const ESPERA_BUSQUEDA_MS = 300;

// Lista de préstamos (boceto 10/20): primero los abiertos, del que vence antes al que vence
// después, y luego los devueltos (el orden lo da el servidor). El estado se calcula con la
// fecha local de quien mira. Los filtros Activos / Vencidos / Devueltos, la búsqueda y las páginas los resuelve el servidor y viven en la dirección (?estado=…&q=…&pagina=…).
export default function Prestamos() {
  const [params, setParams] = useSearchParams();
  const vista = vistaDesdeUrl(params);
  const { carga, recargar, actualizando } = usePrestamos(vista);
  const navegar = useNavigate();
  // Al volver de eliminar un préstamo llega "eliminado" (comprobante y equipo).
  const [eliminado, descartarEliminado] = useMarcaDeNavegacion('eliminado', esTexto);
  // Y al volver de devolver uno, "devuelto" (también comprobante y equipo).
  const [devuelto, descartarDevuelto] = useMarcaDeNavegacion('devuelto', esTexto);

  // Lo que se escribe en el buscador pasa a la dirección tras una pausa corta (siempre desde la
  // página 1). El texto se guarda aparte: la dirección lo recorta, y escribir "ana " con el
  // espacio final no debe perderlo. Si la dirección cambia por fuera (atrás, adelante), el texto
  // la sigue.
  const [escrito, setEscrito] = useState(vista.q);
  // La dirección de ahora, para leerla cuando vence la espera sin que el efecto dependa de ella:
  // si dependiera, cada cambio de dirección lo reiniciaría y escribiría una navegación de más.
  const direccion = useRef({ params, setParams });
  useEffect(() => {
    direccion.current = { params, setParams };
  });
  useEffect(() => {
    const espera = setTimeout(() => {
      const { params: actuales, setParams: escribir } = direccion.current;
      const actual = vistaDesdeUrl(actuales);
      const q = escrito.trim();
      // Si la dirección ya tiene esta búsqueda no hay nada que escribir (ni una entrada nueva).
      if (q === actual.q) return;
      escribir(parametrosDeVista({ ...actual, q, pagina: 1 }), { replace: true });
    }, ESPERA_BUSQUEDA_MS);
    return () => clearTimeout(espera);
  }, [escrito]);
  // Ajuste durante el render (lo que React recomienda en vez de un efecto): cuando la dirección
  // trae otra búsqueda, el texto la sigue.
  const [qVista, setQVista] = useState(vista.q);
  if (qVista !== vista.q) {
    setQVista(vista.q);
    setEscrito((actual) => (actual.trim() === vista.q ? actual : vista.q));
  }

  const ultimaPedida = useRef(parametrosDeVista(vista).toString());
  const textoParams = params.toString();
  useEffect(() => {
    ultimaPedida.current = parametrosDeVista(
      vistaDesdeUrl(new URLSearchParams(textoParams)),
    ).toString();
  }, [textoParams]);

  // Cambiar de filtro o de página reescribe la dirección (sin la búsqueda a medias: esa la
  // escribe el efecto de arriba). Cambiar de filtro vuelve a la página 1.
  function irA(cambios: Partial<VistaLista>) {
    const siguiente = parametrosDeVista({ ...vista, ...cambios });
    // Pedir lo que ya se pidió (o se está viendo) no escribe otra entrada igual en el historial:
    // un doble clic llega antes de que la dirección cambie, así que se compara con lo último
    // pedido y no solo con la vista de este render.
    if (siguiente.toString() === ultimaPedida.current) return;
    ultimaPedida.current = siguiente.toString();
    setParams(siguiente);
  }

  // Al abrir un préstamo se guarda la vista de la lista: así "Volver" y las salidas del detalle
  // regresan a ella.
  const alDetalle = { lista: params.toString() };

  const hoy = hoyLocal();
  const pagina = carga.estado === 'listo' ? carga.datos : null;
  const visibles = pagina?.prestamos ?? [];

  // Si se pidió una página que no existe (?pagina=999), el servidor devuelve la última: la
  // dirección se corrige a esa, sin entrada nueva en el historial. Solo con la respuesta de la
  // vista que se pide ahora (no mientras se ve la anterior atenuada).
  const paginaReal = pagina !== null && !actualizando ? pagina.pagina : null;
  useEffect(() => {
    if (paginaReal === null) return;
    const { params: actuales, setParams: escribir } = direccion.current;
    const actual = vistaDesdeUrl(actuales);
    if (actual.pagina === paginaReal) return;
    escribir(parametrosDeVista({ ...actual, pagina: paginaReal }), { replace: true });
  }, [paginaReal]);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <Titulo>Préstamos</Titulo>
        <Link
          to="/prestamos/nuevo"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-acento bg-acento px-[18px] text-[14.5px] font-semibold whitespace-nowrap text-white hover:brightness-110"
        >
          <Icono nombre="mas" tamano={17} />
          Registrar préstamo
        </Link>
      </header>

      {eliminado !== null && (
        <Aviso alCerrar={descartarEliminado}>
          Préstamo {eliminado} eliminado. El equipo quedó disponible.
        </Aviso>
      )}

      {devuelto !== null && (
        <Aviso alCerrar={descartarDevuelto}>Préstamo {devuelto} devuelto.</Aviso>
      )}

      {/* Los filtros y el buscador se quedan aunque la lista falle: si no, un error que se repite
          (por ejemplo, una búsqueda que el servidor rechaza) no tendría salida. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FiltrosPrestamos
          activo={vista.estado}
          conteos={pagina?.conteos}
          alElegir={(estado) => irA({ estado, pagina: 1 })}
        />
        <Buscador valor={escrito} alCambiar={setEscrito} texto="Buscar equipo o persona" />
      </div>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los préstamos…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' && (
        <>
          {/* Mientras llega la vista nueva se ve la anterior, atenuada. */}
          <div aria-busy={actualizando} className={actualizando ? 'opacity-60' : undefined}>
            {visibles.length === 0 ? (
              <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
                {textoVacio(vista)}
              </p>
            ) : (
              <Tabla
                columnas={['Equipo', 'Con', 'Sale', 'Vence', 'Estado']}
                densidad="amplia"
                anchoMinimo="min-w-[640px]"
              >
                {visibles.map((prestamo) => (
                  // Toda la fila abre el detalle; el enlace del nombre es el camino con teclado.
                  <tr
                    key={prestamo.id}
                    onClick={(evento) => {
                      // Un clic en el enlace del nombre ya navega (o abre otra pestaña con
                      // Ctrl): la fila no debe navegar otra vez, o "atrás" necesitaría dos clics.
                      if ((evento.target as Element).closest('a')) return;
                      void navegar(`/prestamos/${prestamo.id}`, { state: alDetalle });
                    }}
                    className="min-h-[62px] cursor-pointer border-b border-rl-linea last:border-b-0 hover:bg-rl-hover"
                  >
                    <Celda>
                      <Link
                        to={`/prestamos/${prestamo.id}`}
                        state={alDetalle}
                        className="font-bold text-rl-tinta hover:underline"
                      >
                        {nombreDe(prestamo.equipo)}
                      </Link>
                    </Celda>
                    <Celda>{prestamo.persona}</Celda>
                    <Celda className="text-sm">{fechaCorta(prestamo.fechaSalida, false)}</Celda>
                    <Celda className="text-sm">{fechaCorta(prestamo.fechaPrevista, false)}</Celda>
                    <Celda>
                      <PildoraPrestamo estado={estadoDe(prestamo, hoy)} />
                    </Celda>
                  </tr>
                ))}
              </Tabla>
            )}
          </div>

          {pagina && (
            <Paginacion
              pagina={pagina.pagina}
              paginas={pagina.paginas}
              ocupada={actualizando}
              alIr={(destino) => irA({ pagina: destino })}
            />
          )}
        </>
      )}
    </>
  );
}

// El mensaje de confirmación que queda sobre la lista después de eliminar o devolver.
function Aviso({ children, alCerrar }: { children: ReactNode; alCerrar: () => void }) {
  return (
    <p
      role="status"
      className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal"
    >
      <Icono nombre="check" tamano={17} />
      <span className="flex-1">{children}</span>
      <Boton variante="texto" onClick={alCerrar}>
        Cerrar
      </Boton>
    </p>
  );
}
