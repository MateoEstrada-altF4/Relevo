import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { EquipoDisponible } from './misPrestamos.ts';
import { useCarga } from './useCarga.ts';

async function leerDisponibles(signal: AbortSignal): Promise<Respuesta<EquipoDisponible[]>> {
  const respuesta = await pedir<{ equipos: EquipoDisponible[] }>('/api/equipos/disponibles', {
    signal,
  });
  return respuesta.ok ? { ok: true, datos: respuesta.datos.equipos } : respuesta;
}

// Los equipos que se pueden pedir (GET /api/equipos/disponibles): solo qué son y cuál.
export function useDisponibles() {
  return useCarga(leerDisponibles);
}
