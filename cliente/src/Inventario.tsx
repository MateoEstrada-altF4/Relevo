import { useState } from 'react';
import { Alerta, Boton, Titulo } from './components/Controles.tsx';
import Buscador from './components/Buscador.tsx';
import { mayusculaInicial, nombreDe } from './formato.ts';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import { useEquipos } from './useEquipos.ts';
import type { Equipo } from './useEquipos.ts';

// "laptop" → "Laptops", "monitor" → "Monitores", "cable" → "Cables": las palabras que terminan
// en r, l, n, d o z llevan "es"; el resto, "s" (las extranjeras como laptop también).
function plural(tipo: string): string {
  const nombre = mayusculaInicial(tipo);
  return /[rlndz]$/i.test(nombre) ? `${nombre}es` : `${nombre}s`;
}

// "12 equipos: 5 disponibles, 6 prestados y 1 de baja." (solo los estados que existen).
function resumen(equipos: Equipo[]): string {
  const cuenta = (estado: Equipo['estado']) => equipos.filter((e) => e.estado === estado).length;
  const partes = [
    [cuenta('disponible'), (n: number) => `${n} ${n === 1 ? 'disponible' : 'disponibles'}`],
    [cuenta('prestado'), (n: number) => `${n} ${n === 1 ? 'prestado' : 'prestados'}`],
    [cuenta('en_mantenimiento'), (n: number) => `${n} en mantenimiento`],
    [cuenta('de_baja'), (n: number) => `${n} de baja`],
  ] as const;
  const textos = partes.filter(([n]) => n > 0).map(([n, texto]) => texto(n));
  const total = `${equipos.length} ${equipos.length === 1 ? 'equipo' : 'equipos'}`;
  if (textos.length === 0) return `${total}.`;
  const ultimo = textos.pop() as string;
  return `${total}: ${textos.length > 0 ? `${textos.join(', ')} y ` : ''}${ultimo}.`;
}

// Inventario del encargado: solo lectura. Cada equipo es una tarjeta, con filtros por tipo
// (con su cantidad) y búsqueda. Los cambios los hace el administrador.
export default function Inventario() {
  const { carga, equipos, recargar } = useEquipos();
  const [tipo, setTipo] = useState('');
  const [busqueda, setBusqueda] = useState('');

  const tipos = [...new Set(equipos.map((equipo) => equipo.tipo))];
  const texto = busqueda.trim().toLowerCase();
  const visibles = equipos.filter(
    (equipo) =>
      (tipo === '' || equipo.tipo === tipo) &&
      `${nombreDe(equipo)} ${equipo.tipo} ${equipo.numero} ${equipo.numeroSerie ?? ''}`
        .toLowerCase()
        .includes(texto),
  );

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Titulo>Inventario</Titulo>
          {carga.estado === 'listo' && <p className="m-0 text-rl-suave">{resumen(equipos)}</p>}
        </div>
        <p className="m-0 text-sm text-rl-suave">
          Solo lectura. Los cambios los hace el administrador.
        </p>
      </header>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando el inventario…</p>}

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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por tipo">
              <Pastilla activa={tipo === ''} alPulsar={() => setTipo('')}>
                Todos {equipos.length}
              </Pastilla>
              {tipos.map((nombre) => (
                <Pastilla key={nombre} activa={tipo === nombre} alPulsar={() => setTipo(nombre)}>
                  {plural(nombre)} {equipos.filter((e) => e.tipo === nombre).length}
                </Pastilla>
              ))}
            </div>
            <Buscador valor={busqueda} alCambiar={setBusqueda} />
          </div>

          {visibles.length === 0 ? (
            <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
              {equipos.length === 0
                ? 'Todavía no hay equipos en el inventario.'
                : `Sin resultados para “${busqueda.trim()}”`}
            </p>
          ) : (
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3.5 p-0">
              {visibles.map((equipo) => (
                <li key={equipo.id} aria-label={nombreDe(equipo)}>
                  <TarjetaEquipo
                    tipo={equipo.tipo}
                    numero={equipo.numero}
                    estado={equipo.estado}
                    proximoMantenimiento={equipo.proximoMantenimiento}
                    tieneHistorial={equipo.tieneHistorial}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function Pastilla({
  activa,
  alPulsar,
  children,
}: {
  activa: boolean;
  alPulsar: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={alPulsar}
      className={`min-h-11 rounded-full border px-4 text-[14.5px] font-semibold ${
        activa
          ? 'border-acento bg-acento text-white'
          : 'border-rl-linea bg-white text-rl-tinta hover:bg-rl-hover'
      }`}
    >
      {children}
    </button>
  );
}
