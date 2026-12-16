import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { MAX_PAGINAS, unirPaginas, urlMisPrestamos } from './misPrestamos.ts';
import type { PaginaMisPrestamos } from './misPrestamos.ts';
import { useCarga } from './useCarga.ts';

// Pide TODO el historial de la persona, página por página (ver unirPaginas). Es una función de
// módulo, no de componente: useCarga exige que "leer" sea estable.
async function leerTodos(signal: AbortSignal): Promise<Respuesta<PaginaMisPrestamos>> {
  const primera = await pedir<PaginaMisPrestamos>(urlMisPrestamos(1), { signal });
  if (!primera.ok) return primera;
  const paginas = [primera.datos];
  const total = Math.min(primera.datos.paginas, MAX_PAGINAS);
  for (let numero = 2; numero <= total; numero++) {
    const siguiente = await pedir<PaginaMisPrestamos>(urlMisPrestamos(numero), { signal });
    if (!siguiente.ok) return siguiente;
    paginas.push(siguiente.datos);
  }
  return { ok: true, datos: unirPaginas(paginas) };
}

// Los préstamos de la persona de la cuenta (GET /api/mis-prestamos), con estados de carga y error:
// la usan «Mis equipos», «Mis préstamos» y «Mi préstamo».
export function useMisPrestamos() {
  return useCarga(leerTodos);
}
