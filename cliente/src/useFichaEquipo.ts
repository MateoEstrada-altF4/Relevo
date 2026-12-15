import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { Mantenimiento } from './useMantenimientos.ts';
import type { Prestamo } from './prestamos.ts';
import { useCarga } from './useCarga.ts';
import type { DatosMantenimiento, Equipo } from './useEquipos.ts';

interface DatosFicha {
  equipo: Equipo;
  prestamos: Prestamo[];
  mantenimientos: Mantenimiento[];
}

// Todo lo que muestra la ficha de un equipo, pedido a la vez: el equipo, quién lo ha tenido y sus
// mantenimientos. Si cualquiera falla, falla la ficha entera (con su 404 si el equipo no existe).
// Enviar a mantenimiento y registrar uno devuelven null si salió bien, o el mensaje de error; y
// siempre vuelven a pedir la ficha (un 409 significa que otra persona cambió el equipo).
export function useFichaEquipo(id: number) {
  const leer = useCallback(
    async (signal: AbortSignal): Promise<Respuesta<DatosFicha>> => {
      const [equipo, prestamos, mantenimientos] = await Promise.all([
        pedir<{ equipo: Equipo }>(`/api/equipos/${id}`, { signal }),
        pedir<{ prestamos: Prestamo[] }>(`/api/equipos/${id}/prestamos`, { signal }),
        pedir<{ mantenimientos: Mantenimiento[] }>(`/api/equipos/${id}/mantenimientos`, {
          signal,
        }),
      ]);
      if (!equipo.ok) return equipo;
      if (!prestamos.ok) return prestamos;
      if (!mantenimientos.ok) return mantenimientos;
      return {
        ok: true,
        datos: {
          equipo: equipo.datos.equipo,
          prestamos: prestamos.datos.prestamos,
          mantenimientos: mantenimientos.datos.mantenimientos,
        },
      };
    },
    [id],
  );
  const { carga, recargar } = useCarga(leer);

  const enviar = useCallback(
    async (ruta: string, cuerpo: unknown): Promise<string | null> => {
      const respuesta = await pedir(ruta, { metodo: 'POST', cuerpo });
      await recargar();
      return respuesta.ok ? null : respuesta.error;
    },
    [recargar],
  );

  return {
    carga,
    recargar,
    enviarAMantenimiento: () => enviar(`/api/equipos/${id}/mantenimiento/envio`, {}),
    registrarMantenimiento: (datos: DatosMantenimiento) =>
      enviar(`/api/equipos/${id}/mantenimiento`, datos),
  };
}
