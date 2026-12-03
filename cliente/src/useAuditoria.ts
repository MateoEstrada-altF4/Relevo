import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { urlAuditoria } from './auditoria.ts';
import type { PaginaAuditoria, VistaAuditoria } from './auditoria.ts';
import { useCarga } from './useCarga.ts';

// Una página con la petición que la trajo: así se sabe si lo que hay en pantalla es de la vista
// que se pide ahora o de la anterior.
type PaginaCargada = PaginaAuditoria & { clave: string };

// Una página de la auditoría para la vista pedida (ver useCarga: se pide al abrir la pantalla y
// cada vez que cambia la vista, y una respuesta vieja nunca pisa a una nueva). Con datos en
// pantalla, se quedan hasta que llegan los nuevos; mientras tanto `actualizando` es true.
export function useAuditoria(vista: VistaAuditoria) {
  const { accion, pagina } = vista;
  const url = urlAuditoria({ accion, pagina });
  const leer = useCallback(
    async (signal: AbortSignal): Promise<Respuesta<PaginaCargada>> => {
      const respuesta = await pedir<PaginaAuditoria>(url, { signal });
      return respuesta.ok ? { ...respuesta, datos: { ...respuesta.datos, clave: url } } : respuesta;
    },
    [url],
  );
  const { carga, recargar } = useCarga(leer);
  const actualizando = carga.estado === 'listo' && carga.datos.clave !== url;
  return { carga, recargar, actualizando };
}
