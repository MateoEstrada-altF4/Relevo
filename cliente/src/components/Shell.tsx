import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Icono, Logo } from './Iconos.tsx';
import { useTotalDeAvisos } from '../AvisosContexto.tsx';
import { useTotalDeSolicitudes } from '../SolicitudesContexto.tsx';
import { textoContador } from '../avisos.ts';
import { esRutaDeAvisos, SECCIONES } from '../navegacion.ts';
import type { RutaSeccion } from '../navegacion.ts';
import { textoContadorSolicitudes } from '../solicitudes.ts';
import { useSalir } from '../useSalir.ts';
import { useSalud } from '../useSalud.ts';
import { NOMBRE_ROL } from '../useSesion.ts';
import type { UsuarioSesion } from '../useSesion.ts';

function iniciales(nombre: string): string {
  return nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((palabra) => palabra[0].toUpperCase())
    .join('');
}

// Estructura de las pantallas con sesión: barra lateral con el logo, las secciones del rol y
// la cuenta, y el contenido a la derecha. NavLink marca la sección de la dirección actual
// (también en sus subpáginas, como /prestamos/12) y le pone aria-current="page".
export default function Shell({
  usuario,
  cerrarSesion,
  children,
}: {
  usuario: UsuarioSesion;
  cerrarSesion: () => Promise<string | null>;
  children: ReactNode;
}) {
  // Si el cierre falla, la sesión sigue visible y se avisa debajo de los datos de la cuenta.
  const { error, saliendo, salir } = useSalir(cerrarSesion);
  // Cuántos avisos hay abiertos: el número junto a «Avisos» se ve desde cualquier pantalla.
  const totalAvisos = useTotalDeAvisos();
  // Y, para el encargado, cuántas solicitudes esperan respuesta junto a «Solicitudes».
  const totalSolicitudes = useTotalDeSolicitudes();
  // El número y el texto del lector de pantalla de las secciones que llevan contador.
  const contadorDe = (ruta: RutaSeccion): { total: number; texto: string } | null => {
    if (esRutaDeAvisos(ruta)) return { total: totalAvisos, texto: textoContador(totalAvisos) };
    if (ruta === '/solicitudes') {
      return { total: totalSolicitudes, texto: textoContadorSolicitudes(totalSolicitudes) };
    }
    return null;
  };
  return (
    <div className="sistema-rl flex min-h-dvh flex-wrap bg-rl-fondo font-cuerpo text-[15px] leading-snug text-rl-tinta">
      <aside className="flex min-w-0 flex-[1_1_236px] flex-col border-r border-rl-linea bg-white">
        <div className="border-b border-rl-linea px-5 pt-6 pb-5.5">
          <Logo />
        </div>
        <nav aria-label="Principal">
          <ul className="m-0 list-none p-0">
            {SECCIONES[usuario.rol].map((seccion) => {
              const contador = contadorDe(seccion.ruta);
              return (
                <li key={seccion.ruta}>
                  <NavLink
                    to={seccion.ruta}
                    aria-label={contador?.texto}
                    className={({ isActive }) =>
                      `flex min-h-[50px] items-center gap-3 border-b border-rl-linea px-5 text-[14.5px] font-semibold ${
                        isActive ? 'bg-acento text-white' : 'text-rl-tinta hover:bg-rl-hover'
                      }`
                    }
                  >
                    <Icono nombre={seccion.icono} />
                    {seccion.etiqueta}
                    {contador !== null && contador.total > 0 && (
                      <span
                        aria-hidden="true"
                        className="ml-auto min-w-6 rounded-full bg-rl-aviso px-2 py-0.5 text-center text-xs font-bold text-rl-tinta"
                      >
                        {contador.total}
                      </span>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-auto">
          <EstadoDelSistema />
          {error !== null && (
            <p
              role="alert"
              className="m-0 border-t border-rl-linea bg-[#fdeee8] px-5 py-2.5 text-xs text-rl-peligro"
            >
              {error}
            </p>
          )}
          <div className="flex items-center gap-2.5 border-t border-rl-linea py-3.5 pr-3 pl-5">
            <span
              aria-hidden="true"
              className="flex size-[34px] flex-none items-center justify-center rounded-full bg-rl-celeste text-xs font-bold text-rl-teal"
            >
              {iniciales(usuario.nombre)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-semibold">{usuario.nombre}</div>
              <div className="text-[12.5px] text-rl-suave">{NOMBRE_ROL[usuario.rol]}</div>
            </div>
            <button
              type="button"
              onClick={() => void salir()}
              disabled={saliendo}
              aria-label="Cerrar sesión"
              className="flex size-11 flex-none items-center justify-center rounded-lg text-rl-suave hover:bg-rl-hover"
            >
              <Icono nombre="salir" />
            </button>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-[999_1_560px] flex-col gap-5.5 px-[clamp(16px,3vw,40px)] pt-[30px] pb-14">
        {children}
      </main>
    </div>
  );
}

// El estado del servidor y de la base, en pequeño. Se comprueba cada pocos segundos mientras
// hay sesión; el texto dice lo mismo que el color del punto.
function EstadoDelSistema() {
  const salud = useSalud();
  if (salud.estado === 'cargando') {
    return <p className="m-0 px-5 pb-3 text-xs text-rl-suave">Comprobando el servidor…</p>;
  }
  const servidorOk = salud.estado === 'listo';
  const bdOk = servidorOk && salud.bd === 'conectada';
  return (
    <ul className="m-0 flex list-none flex-col gap-1 px-5 pb-3 text-xs text-rl-suave">
      <Punto ok={servidorOk} texto={`Servidor: ${servidorOk ? 'en marcha' : 'sin respuesta'}`} />
      <Punto ok={bdOk} texto={`Base de datos: ${bdOk ? 'conectada' : 'sin conexión'}`} />
    </ul>
  );
}

function Punto({ ok, texto }: { ok: boolean; texto: string }) {
  return (
    <li className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className={`size-2 flex-none rounded-full ${ok ? 'bg-emerald-500' : 'bg-rose-500'}`}
      />
      {texto}
    </li>
  );
}
