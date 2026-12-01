import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import Buscador from './components/Buscador.tsx';
import { Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import { Icono } from './components/Iconos.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import { fechaCorta, nombreDe } from './formato.ts';
import { coincide, estadoDe, hoyLocal } from './prestamos.ts';
import { usePrestamos } from './usePrestamos.ts';

// Lista de préstamos (boceto 10/20): primero los abiertos, del que vence antes al que vence
// después, y luego los devueltos (el orden lo da el servidor). El estado se calcula con la
// fecha local de quien mira. Los filtros Activos / Vencidos / Devueltos llegan con el Issue #11.
export default function Prestamos() {
  const { carga, prestamos, recargar } = usePrestamos();
  const [busqueda, setBusqueda] = useState('');
  const navegar = useNavigate();
  const ubicacion = useLocation();
  // Al volver de eliminar un préstamo llega "eliminado" (comprobante y equipo). Se copia a un
  // estado propio y se borra enseguida del historial, para que al recargar no salga otra vez.
  const marca = (ubicacion.state as { eliminado?: string } | null)?.eliminado;
  const [eliminado, setEliminado] = useState(typeof marca === 'string' ? marca : null);
  useEffect(() => {
    if (marca !== undefined) void navegar(ubicacion.pathname, { replace: true, state: null });
  }, [marca, navegar, ubicacion.pathname]);
  const hoy = hoyLocal();
  const visibles = prestamos.filter((prestamo) => coincide(prestamo, busqueda));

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
        <p
          role="status"
          className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal"
        >
          <Icono nombre="check" tamano={17} />
          <span className="flex-1">
            Préstamo {eliminado} eliminado. El equipo quedó disponible.
          </span>
          <Boton variante="texto" onClick={() => setEliminado(null)}>
            Cerrar
          </Boton>
        </p>
      )}

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los préstamos…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' && (
        <>
          <Buscador valor={busqueda} alCambiar={setBusqueda} texto="Buscar equipo o persona" />

          {visibles.length === 0 ? (
            <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
              {prestamos.length === 0
                ? 'Todavía no hay préstamos. Registra el primero con «Registrar préstamo».'
                : `Sin resultados para “${busqueda.trim()}”`}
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
                    void navegar(`/prestamos/${prestamo.id}`);
                  }}
                  className="min-h-[62px] cursor-pointer border-b border-rl-linea last:border-b-0 hover:bg-rl-hover"
                >
                  <Celda>
                    <Link
                      to={`/prestamos/${prestamo.id}`}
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
        </>
      )}
    </>
  );
}
