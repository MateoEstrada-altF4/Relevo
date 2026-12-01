import { useCallback, useEffect, useRef, useState } from 'react';
import type { Respuesta } from './api.ts';

export type Carga<T> =
  { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'listo'; datos: T };

// Pide unos datos al servidor al abrir la pantalla y los vuelve a pedir con recargar().
//   - Cada petición nueva cancela la anterior, y al cerrar la pantalla se cancela la que quede:
//     una respuesta vieja nunca pisa a una nueva ni llega a una pantalla que ya no está.
//   - recargar() desde un error vuelve a "cargando" (y así desaparece el botón Reintentar); con
//     datos en pantalla, los deja visibles hasta que llegan los nuevos.
//   - poner() cambia los datos con algo que ya se tiene, como la respuesta de un PATCH.
// "leer" debe ser estable (una función de módulo o un useCallback): si cambia, se vuelve a pedir.
export function useCarga<T>(leer: (signal: AbortSignal) => Promise<Respuesta<T>>) {
  const [carga, setCarga] = useState<Carga<T>>({ estado: 'cargando' });
  const enCurso = useRef<AbortController | null>(null);

  // El setCarga va dentro del .then: así el estado solo cambia cuando llega la respuesta, nunca
  // en el mismo momento en que el efecto pide los datos.
  // Resuelve true si los datos nuevos quedaron en pantalla, y false si la petición falló o la
  // canceló otra más nueva: así quien recarga sabe si puede decir "ya está actualizada".
  const pedirDatos = useCallback((): Promise<boolean> => {
    enCurso.current?.abort();
    const control = new AbortController();
    enCurso.current = control;
    return leer(control.signal).then((respuesta) => {
      if (control.signal.aborted) return false;
      setCarga(
        respuesta.ok
          ? { estado: 'listo', datos: respuesta.datos }
          : { estado: 'error', mensaje: respuesta.error },
      );
      return respuesta.ok;
    });
  }, [leer]);

  useEffect(() => {
    void pedirDatos();
    return () => enCurso.current?.abort();
  }, [pedirDatos]);

  const recargar = useCallback(async (): Promise<boolean> => {
    setCarga((actual) => (actual.estado === 'error' ? { estado: 'cargando' } : actual));
    return pedirDatos();
  }, [pedirDatos]);

  const poner = useCallback((datos: T) => {
    enCurso.current?.abort();
    setCarga({ estado: 'listo', datos });
  }, []);

  return { carga, recargar, poner };
}
