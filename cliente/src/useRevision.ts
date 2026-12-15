import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { urlEjecuciones } from './revision.ts';
import type { ConfiguracionRevision, PaginaEjecuciones } from './revision.ts';
import { useCarga } from './useCarga.ts';

interface DatosRevision {
  configuracion: ConfiguracionRevision;
  ejecuciones: PaginaEjecuciones;
}

// La programación y la bitácora de la revisión diaria, pedidas a la vez para la página que se mira.
// Cada acción devuelve null si salió bien, o el mensaje de error para mostrarlo.
export function useRevision(pagina: number) {
  const leer = useCallback(
    async (signal: AbortSignal): Promise<Respuesta<DatosRevision>> => {
      const [configuracion, ejecuciones] = await Promise.all([
        pedir<{ configuracion: ConfiguracionRevision }>('/api/configuracion/revision', { signal }),
        pedir<PaginaEjecuciones>(urlEjecuciones(pagina), { signal }),
      ]);
      if (!configuracion.ok) return configuracion;
      if (!ejecuciones.ok) return ejecuciones;
      return {
        ok: true,
        datos: { configuracion: configuracion.datos.configuracion, ejecuciones: ejecuciones.datos },
      };
    },
    [pagina],
  );
  const { carga, recargar } = useCarga(leer);

  const guardar = useCallback(
    async (hora: string, zonaHoraria: string): Promise<string | null> => {
      const respuesta = await pedir('/api/configuracion/revision', {
        metodo: 'PUT',
        cuerpo: { hora, zonaHoraria },
      });
      if (!respuesta.ok) return respuesta.error;
      await recargar();
      return null;
    },
    [recargar],
  );

  // «Ejecutar ahora»: la misma ruta que «Revisar ahora» de Avisos. Es seguro repetirla: los
  // avisos que ya existen no se duplican.
  const ejecutarAhora = useCallback(async (): Promise<string | null> => {
    const respuesta = await pedir('/api/avisos/revision', { metodo: 'POST' });
    await recargar();
    return respuesta.ok ? null : respuesta.error;
  }, [recargar]);

  return { carga, recargar, guardar, ejecutarAhora };
}
