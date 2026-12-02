import { useState } from 'react';
import { mantenimientoDe } from '../acciones.ts';
import { nombreDe } from '../formato.ts';
import type { DatosMantenimiento, Equipo } from '../useEquipos.ts';
import {
  DialogoEnviarMantenimiento,
  DialogoRegistrarMantenimiento,
} from './DialogosMantenimiento.tsx';
import EnlaceAccion from './EnlaceAccion.tsx';

// Las acciones de mantenimiento de un equipo y las ventanas que abren. Solo se ofrece lo que cabe
// (ver mantenimientoDe); si no cabe nada, no se dibuja nada. La usan el inventario del encargado
// y la tabla de equipos del administrador. Si el servidor acepta, la ventana se cierra; si lo
// rechaza, se queda abierta con el error.
export default function AccionesMantenimiento({
  equipo,
  alEnviar,
  alRegistrar,
}: {
  equipo: Equipo;
  alEnviar: (id: number) => Promise<string | null>;
  alRegistrar: (id: number, datos: DatosMantenimiento) => Promise<string | null>;
}) {
  const [abierto, setAbierto] = useState<'enviar' | 'registrar' | null>(null);
  const acciones = mantenimientoDe(equipo);
  // Con una ventana abierta no se corta el dibujo: si el equipo cambió mientras tanto (un 409
  // recarga la lista y ya no cabe ninguna acción), la ventana sigue ahí mostrando el error.
  if (acciones.length === 0 && abierto === null) return null;
  const nombre = nombreDe(equipo);

  async function conCierre(accion: () => Promise<string | null>): Promise<string | null> {
    const resultado = await accion();
    if (resultado === null) setAbierto(null);
    return resultado;
  }

  return (
    <>
      {acciones.includes('enviar') && (
        <EnlaceAccion
          alPulsar={() => setAbierto('enviar')}
          etiqueta={`Enviar ${nombre} a mantenimiento`}
        >
          Enviar a mant.
        </EnlaceAccion>
      )}
      {acciones.includes('registrar') && (
        <EnlaceAccion
          alPulsar={() => setAbierto('registrar')}
          etiqueta={`Registrar mantenimiento de ${nombre}`}
        >
          Registrar mant.
        </EnlaceAccion>
      )}
      {abierto === 'enviar' && (
        <DialogoEnviarMantenimiento
          equipo={equipo}
          alConfirmar={() => conCierre(() => alEnviar(equipo.id))}
          alCerrar={() => setAbierto(null)}
        />
      )}
      {abierto === 'registrar' && (
        <DialogoRegistrarMantenimiento
          equipo={equipo}
          alEnviar={(datos) => conCierre(() => alRegistrar(equipo.id, datos))}
          alCerrar={() => setAbierto(null)}
        />
      )}
    </>
  );
}
