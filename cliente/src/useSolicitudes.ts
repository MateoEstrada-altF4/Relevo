import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { urlSolicitudes } from './solicitudes.ts';
import type { PaginaSolicitudes, VistaSolicitudes } from './solicitudes.ts';
import { useCarga } from './useCarga.ts';

// Una página con la petición que la trajo: así se sabe si lo que hay en pantalla es de la vista
// que se pide ahora o de la anterior.
type PaginaCargada = PaginaSolicitudes & { clave: string };

// Una página de la lista de solicitudes para la vista pedida (GET /api/solicitudes). El servidor
// decide qué ve cada rol: el usuario solo las suyas, el encargado todas. Se pide al abrir la
// pantalla y cada vez que cambia la vista (ver useCarga: una respuesta vieja nunca pisa a una
// nueva). Con datos en pantalla, se quedan hasta que llegan los nuevos; mientras tanto
// `actualizando` es true.
export function useSolicitudes(vista: VistaSolicitudes) {
  const url = urlSolicitudes(vista);
  const leer = useCallback(
    async (signal: AbortSignal): Promise<Respuesta<PaginaCargada>> => {
      const respuesta = await pedir<PaginaSolicitudes>(url, { signal });
      return respuesta.ok ? { ...respuesta, datos: { ...respuesta.datos, clave: url } } : respuesta;
    },
    [url],
  );
  const { carga, recargar } = useCarga(leer);
  const actualizando = carga.estado === 'listo' && carga.datos.clave !== url;
  return { carga, recargar, actualizando };
}
