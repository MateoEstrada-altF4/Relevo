import { useState } from 'react';
import type { ReactNode } from 'react';
import { Alerta, Boton, Titulo } from './Controles.tsx';
import { DialogoBaja, DialogoEliminar } from './Dialogos.tsx';
import FormularioEquipo from './FormularioEquipo.tsx';
import { dosCifras, fechaCorta, nombreDe } from './formato.ts';
import { Icono } from './Iconos.tsx';
import PildoraEstado from './PildoraEstado.tsx';
import { useEquipos } from './useEquipos.ts';
import type { Equipo } from './useEquipos.ts';

// Qué se ve: la lista, o la página de un equipo nuevo o de edición.
type Vista = { tipo: 'lista' } | { tipo: 'nuevo' } | { tipo: 'editar'; equipo: Equipo };
// Las ventanas emergentes que se abren sobre la lista.
type Dialogo = { tipo: 'baja'; equipo: Equipo } | { tipo: 'eliminar'; equipo: Equipo };

export const SUBTITULO =
  'Sin historial se eliminan. Con historial se dan de baja para conservar sus registros.';

// Gestión de equipos del administrador. La acción que se ofrece en cada fila sigue la regla
// del proyecto: sin historial se elimina, con historial se da de baja, y uno prestado no
// admite ninguna (primero se devuelve). El servidor aplica la misma regla.
export default function Equipos() {
  const { carga, equipos, tipos, recargar, crear, editar, eliminar, darDeBaja } = useEquipos();
  const [vista, setVista] = useState<Vista>({ tipo: 'lista' });
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [busqueda, setBusqueda] = useState('');

  // Un cambio que sale bien cierra la ventana o la página; si falla, se queda abierta con el error.
  async function conCierre(accion: () => Promise<string | null>): Promise<string | null> {
    const resultado = await accion();
    if (resultado === null) {
      setDialogo(null);
      setVista({ tipo: 'lista' });
    }
    return resultado;
  }

  if (carga.estado === 'listo' && vista.tipo !== 'lista') {
    return (
      <FormularioEquipo
        key={vista.tipo === 'editar' ? vista.equipo.id : 'nuevo'}
        tipos={tipos}
        inicial={vista.tipo === 'editar' ? vista.equipo : undefined}
        alEnviar={(cuerpo) =>
          conCierre(() =>
            vista.tipo === 'editar' ? editar(vista.equipo.id, cuerpo) : crear(cuerpo),
          )
        }
        alVolver={() => setVista({ tipo: 'lista' })}
      />
    );
  }

  const texto = busqueda.trim().toLowerCase();
  const visibles = equipos.filter((equipo) =>
    `${nombreDe(equipo)} ${equipo.tipo} ${equipo.numero} ${equipo.numeroSerie ?? ''}`
      .toLowerCase()
      .includes(texto),
  );

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Titulo>Equipos</Titulo>
          <p className="m-0 max-w-[62ch] text-rl-suave">{SUBTITULO}</p>
        </div>
        {carga.estado === 'listo' && (
          <Boton onClick={() => setVista({ tipo: 'nuevo' })}>
            <Icono nombre="mas" tamano={17} />
            Nuevo equipo
          </Boton>
        )}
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
          <Buscador valor={busqueda} alCambiar={setBusqueda} />

          {visibles.length === 0 ? (
            <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
              {equipos.length === 0
                ? 'Todavía no hay equipos en el inventario. Crea el primero con «Nuevo equipo».'
                : `Sin resultados para “${busqueda.trim()}”`}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-[10px] border border-rl-linea bg-white">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-rl-linea font-datos text-[11.5px] font-medium tracking-[0.06em] text-rl-suave uppercase">
                    <Cabecera>Equipo</Cabecera>
                    <Cabecera>Estado</Cabecera>
                    <Cabecera>Mant.</Cabecera>
                    <Cabecera>Préstamos</Cabecera>
                    <Cabecera>Acciones</Cabecera>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((equipo) => (
                    <tr
                      key={equipo.id}
                      className="min-h-[62px] border-b border-rl-linea last:border-b-0"
                    >
                      <td className="px-[18px] py-[9px]">
                        <span className="flex items-center gap-2.5">
                          <span className="w-8 font-display text-[32px] leading-none font-black text-rl-teal [font-stretch:66%]">
                            {dosCifras(equipo.numero)}
                          </span>
                          <strong>{nombreDe(equipo)}</strong>
                        </span>
                      </td>
                      <td className="px-[18px] py-[9px]">
                        <PildoraEstado estado={equipo.estado} />
                      </td>
                      <td className="px-[18px] py-[9px] text-sm">
                        {fechaCorta(equipo.proximoMantenimiento)}
                      </td>
                      <td className="px-[18px] py-[9px] font-datos text-[13px]">
                        {equipo.prestamos}
                      </td>
                      <td className="px-[18px] py-[9px]">
                        <Acciones
                          equipo={equipo}
                          alEditar={() => setVista({ tipo: 'editar', equipo })}
                          alDialogo={(tipo) => setDialogo({ tipo, equipo })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {dialogo?.tipo === 'baja' && (
        <DialogoBaja
          equipo={dialogo.equipo}
          alEnviar={(motivo) => conCierre(() => darDeBaja(dialogo.equipo.id, motivo))}
          alCerrar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === 'eliminar' && (
        <DialogoEliminar
          equipo={dialogo.equipo}
          alConfirmar={() => conCierre(() => eliminar(dialogo.equipo.id))}
          alCerrar={() => setDialogo(null)}
        />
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

export function Buscador({
  valor,
  alCambiar,
}: {
  valor: string;
  alCambiar: (valor: string) => void;
}) {
  return (
    <div className="relative w-full max-w-[340px] min-w-[240px]">
      <span className="pointer-events-none absolute top-3.5 left-3 text-rl-suave">
        <Icono nombre="lupa" tamano={18} />
      </span>
      <label htmlFor="buscar-equipo" className="sr-only">
        Buscar equipo
      </label>
      <input
        id="buscar-equipo"
        type="text"
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        placeholder="Buscar equipo"
        className="min-h-11 w-full rounded-lg border border-rl-entrada bg-white pr-3 pl-[38px]"
      />
    </div>
  );
}

// Solo se ofrece la acción que cabe. Un equipo de baja ya no admite cambios.
function Acciones({
  equipo,
  alEditar,
  alDialogo,
}: {
  equipo: Equipo;
  alEditar: () => void;
  alDialogo: (tipo: 'baja' | 'eliminar') => void;
}) {
  if (equipo.estado === 'de_baja') return null;
  const nombre = nombreDe(equipo);
  return (
    <span className="flex items-center gap-3.5">
      <EnlaceAccion alPulsar={alEditar} etiqueta={`Editar ${nombre}`}>
        Editar
      </EnlaceAccion>
      {equipo.estado === 'prestado' ? (
        <span className="text-[13px] text-rl-suave">Prestado</span>
      ) : equipo.tieneHistorial ? (
        <EnlaceAccion peligro alPulsar={() => alDialogo('baja')} etiqueta={`Dar de baja ${nombre}`}>
          Dar de baja
        </EnlaceAccion>
      ) : (
        <EnlaceAccion
          peligro
          alPulsar={() => alDialogo('eliminar')}
          etiqueta={`Eliminar ${nombre}`}
        >
          Eliminar
        </EnlaceAccion>
      )}
    </span>
  );
}

// `etiqueta` es lo que anuncia el lector de pantalla: sin ella, todos dirían "Editar".
function EnlaceAccion({
  children,
  etiqueta,
  alPulsar,
  peligro = false,
}: {
  children: ReactNode;
  etiqueta: string;
  alPulsar: () => void;
  peligro?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-label={etiqueta}
      className={`px-0.5 py-3 text-sm font-semibold hover:underline ${peligro ? 'text-rl-peligro' : 'text-acento'}`}
    >
      {children}
    </button>
  );
}
