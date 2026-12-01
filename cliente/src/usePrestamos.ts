import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { Prestamo } from './prestamos.ts';
import { useCarga } from './useCarga.ts';

function leerPrestamos(signal: AbortSignal): Promise<Respuesta<{ prestamos: Prestamo[] }>> {
  return pedir<{ prestamos: Prestamo[] }>('/api/prestamos', { signal });
}

// La lista de préstamos del servidor (ver useCarga: se pide al abrir la pantalla y una
// respuesta vieja nunca pisa a una nueva).
export function usePrestamos() {
  const { carga, recargar } = useCarga(leerPrestamos);
  const prestamos = carga.estado === 'listo' ? carga.datos.prestamos : [];
  return { carga, prestamos, recargar };
}
