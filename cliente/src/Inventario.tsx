import { useState } from 'react';
import { Link } from 'react-router';
import AccionesMantenimiento from './components/AccionesMantenimiento.tsx';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import Buscador from './components/Buscador.tsx';
import Pastilla from './components/Pastilla.tsx';
import { etiquetaDeTipo, nombreDe, resumen } from './formato.ts';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import { useEquipos } from './useEquipos.ts';

// Inventario del encargado. Cada equipo es una tarjeta, con filtros por tipo (con su cantidad) y
// búsqueda. Aquí se manda un equipo a mantenimiento y se registra el que ya se hizo; los demás
// cambios (crear, editar, dar de baja) los hace el administrador.
export default function Inventario() {
  const { carga, equipos, recargar, enviarAMantenimiento, registrarMantenimiento } = useEquipos();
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
          Aquí se envían equipos a mantenimiento y se registra. Lo demás lo cambia el administrador.
        </p>
      </header>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando el inventario…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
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
                  {etiquetaDeTipo(nombre, equipos.filter((e) => e.tipo === nombre).length)}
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
                    ultimoMantenimiento={equipo.ultimoMantenimiento}
                    proximoMantenimiento={equipo.proximoMantenimiento}
                    tieneHistorial={equipo.tieneHistorial}
                  />
                  <div className="flex flex-wrap items-center justify-center gap-x-3.5">
                    <Link
                      to={`/inventario/${equipo.id}`}
                      aria-label={`Ver la ficha de ${nombreDe(equipo)}`}
                      className="inline-flex min-h-11 items-center px-1 text-[13.5px] font-semibold text-acento hover:underline"
                    >
                      Ficha
                    </Link>
                    <AccionesMantenimiento
                      equipo={equipo}
                      alEnviar={enviarAMantenimiento}
                      alRegistrar={registrarMantenimiento}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
