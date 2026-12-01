import { useCallback, useEffect, useState } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { Prestamo } from './prestamos.ts';

export type Carga =
  { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'listo' };

function leerPrestamos(signal?: AbortSignal): Promise<Respuesta<{ prestamos: Prestamo[] }>> {
  return pedir<{ prestamos: Prestamo[] }>('/api/prestamos', { signal });
}

// La lista de préstamos del servidor. Se pide al abrir la pantalla; si se cierra antes de que
// llegue, se descarta.
export function usePrestamos() {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [prestamos, setPrestamos] = useState<Prestamo[]>([]);

  const aplicar = useCallback((respuesta: Respuesta<{ prestamos: Prestamo[] }>) => {
    if (!respuesta.ok) {
      setCarga({ estado: 'error', mensaje: respuesta.error });
      return;
    }
    setPrestamos(respuesta.datos.prestamos);
    setCarga({ estado: 'listo' });
  }, []);

  useEffect(() => {
    const control = new AbortController();
    void leerPrestamos(control.signal).then((respuesta) => {
      if (!control.signal.aborted) aplicar(respuesta);
    });
    return () => control.abort();
  }, [aplicar]);

  const recargar = useCallback(async () => {
    setCarga({ estado: 'cargando' });
    aplicar(await leerPrestamos());
  }, [aplicar]);

  return { carga, prestamos, recargar };
}
