import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { useCarga } from './useCarga.ts';

// Un servicio del historial de un equipo. La fecha es el día en que se hizo ("AAAA-MM-DD", sin
// hora ni zona); "registradoPor" es el nombre de quien lo anotó.
export interface Mantenimiento {
  id: number;
  fecha: string;
  descripcion: string;
  registradoPor: string;
  creadoEn: string;
}

// Pide al servidor el historial de mantenimientos de un equipo (el más reciente primero).
// Se usa al abrir la ventana del historial, así que siempre muestra lo último que hay.
export function useMantenimientos(equipoId: number) {
  const leer = useCallback(
    async (signal: AbortSignal): Promise<Respuesta<Mantenimiento[]>> => {
      const respuesta = await pedir<{ mantenimientos: Mantenimiento[] }>(
        `/api/equipos/${equipoId}/mantenimientos`,
        { signal },
      );
      return respuesta.ok ? { ok: true, datos: respuesta.datos.mantenimientos } : respuesta;
    },
    [equipoId],
  );
  return useCarga(leer);
}
