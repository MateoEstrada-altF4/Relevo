import { useState } from 'react';
import { Link } from 'react-router';
import Buscador from './components/Buscador.tsx';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import { SOLICITUDES_LISTAS, urlSolicitar } from './enlacesSolicitudes.ts';
import { nombreDe } from './formato.ts';
import { filtrarDisponibles } from './misPrestamos.ts';
import { useDisponibles } from './useDisponibles.ts';

// Equipos disponibles (boceto 37): lo que se puede pedir ahora, sin datos internos (solo el tipo y
// el número). La búsqueda se hace aquí porque la lista llega completa. Cada tarjeta lleva a pedir
// ese equipo cuando existe esa pantalla (ver enlacesSolicitudes.ts).
export default function Disponibles() {
  const { carga, recargar } = useDisponibles();
  const [busqueda, setBusqueda] = useState('');
  const visibles = carga.estado === 'listo' ? filtrarDisponibles(carga.datos, busqueda) : [];

  return (
    <>
      <header className="flex flex-col gap-1">
        <Titulo>Equipos disponibles</Titulo>
        <p className="m-0 text-rl-suave">
          {SOLICITUDES_LISTAS
            ? 'Elige uno para solicitarlo.'
            : 'Los equipos que están libres ahora.'}
        </p>
      </header>

      <Buscador valor={busqueda} alCambiar={setBusqueda} texto="Buscar equipo" />

      {carga.estado === 'cargando' && (
        <p className="m-0 text-rl-suave">Cargando los equipos disponibles…</p>
      )}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' &&
        (visibles.length === 0 ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            {busqueda.trim() !== ''
              ? `Sin resultados para “${busqueda.trim()}”`
              : 'No hay equipos disponibles ahora mismo. Vuelve a mirar más tarde.'}
          </p>
        ) : (
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(210px,230px))] gap-5 p-0">
            {visibles.map((equipo) => {
              const tarjeta = (
                <TarjetaEquipo
                  tipo={equipo.tipo}
                  numero={equipo.numero}
                  estado="disponible"
                  proximoMantenimiento={null}
                  pie={{
                    titulo: 'Disponible',
                    detalle: SOLICITUDES_LISTAS ? 'Solicitar' : '',
                    fondo: 'disponible',
                  }}
                />
              );
              return (
                <li key={equipo.id} aria-label={nombreDe(equipo)}>
                  {SOLICITUDES_LISTAS ? (
                    <Link
                      to={urlSolicitar(equipo.id)}
                      aria-label={`Solicitar ${nombreDe(equipo)}`}
                      className="block rounded-[7px] hover:brightness-95"
                    >
                      {tarjeta}
                    </Link>
                  ) : (
                    tarjeta
                  )}
                </li>
              );
            })}
          </ul>
        ))}
    </>
  );
}
