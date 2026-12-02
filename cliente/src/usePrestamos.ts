import { useCallback } from 'react';
import { pedir } from './api.ts';
import { hoyLocal, urlConsulta } from './prestamos.ts';
import type { PaginaPrestamos, VistaLista } from './prestamos.ts';
import { useCarga } from './useCarga.ts';

// Una página de la lista de préstamos para la vista pedida (ver useCarga: se pide al abrir la
// pantalla y cada vez que cambia la vista, y una respuesta vieja nunca pisa a una nueva). Con
// datos en pantalla, se quedan hasta que llegan los nuevos. "hoy" es la fecha de quien mira.
export function usePrestamos(vista: VistaLista) {
  const { estado, q, pagina } = vista;
  const leer = useCallback(
    (signal: AbortSignal) =>
      pedir<PaginaPrestamos>(urlConsulta({ estado, q, pagina }, hoyLocal()), { signal }),
    [estado, q, pagina],
  );
  const { carga, recargar } = useCarga(leer);
  return { carga, recargar };
}
