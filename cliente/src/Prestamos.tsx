import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import Buscador from './components/Buscador.tsx';
import { Alerta, Boton, Titulo } from './components/Controles.tsx';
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

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los préstamos…</p>}

      {carga.estado === 'error' && (
        <div className="flex flex-col items-start gap-2">
          <Alerta mensaje={carga.mensaje} />
          <Boton variante="texto" onClick={() => void recargar()}>
            Reintentar
          </Boton>
        </div>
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
            <div className="overflow-x-auto rounded-[10px] border border-rl-linea bg-white">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-rl-linea font-datos text-[11.5px] font-medium tracking-[0.06em] text-rl-suave uppercase">
                    <Cabecera>Equipo</Cabecera>
                    <Cabecera>Con</Cabecera>
                    <Cabecera>Sale</Cabecera>
                    <Cabecera>Vence</Cabecera>
                    <Cabecera>Estado</Cabecera>
                  </tr>
                </thead>
                <tbody>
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
                      <td className="px-[18px] py-4">
                        <Link
                          to={`/prestamos/${prestamo.id}`}
                          className="font-bold text-rl-tinta hover:underline"
                        >
                          {nombreDe(prestamo.equipo)}
                        </Link>
                      </td>
                      <td className="px-[18px] py-4">{prestamo.persona}</td>
                      <td className="px-[18px] py-4 text-sm">
                        {fechaCorta(prestamo.fechaSalida, false)}
                      </td>
                      <td className="px-[18px] py-4 text-sm">
                        {fechaCorta(prestamo.fechaPrevista, false)}
                      </td>
                      <td className="px-[18px] py-4">
                        <PildoraPrestamo estado={estadoDe(prestamo, hoy)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Cabecera({ children }: { children: ReactNode }) {
  return (
    <th scope="col" className="px-[18px] py-2.5 font-medium">
      {children}
    </th>
  );
}
