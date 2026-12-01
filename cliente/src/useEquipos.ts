import { useCallback, useEffect, useState } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';

export type EstadoEquipo = 'disponible' | 'prestado' | 'en_mantenimiento' | 'de_baja';

export interface Equipo {
  id: number;
  tipo: string;
  numero: number;
  numeroSerie: string | null;
  estado: EstadoEquipo;
  // Las fechas de mantenimiento llegan como "AAAA-MM-DD", sin hora ni zona.
  ultimoMantenimiento: string | null;
  proximoMantenimiento: string | null;
  frecuenciaMantenimientoMeses: number | null;
  dadoDeBajaEn: string | null;
  // Cuántos préstamos ha tenido y si tiene historial de cualquier tipo. Con historial el
  // equipo se da de baja; sin él se puede eliminar (el servidor lo comprueba otra vez).
  prestamos: number;
  tieneHistorial: boolean;
  // Quién lo tiene ahora (la persona de su préstamo abierto), o null.
  con: string | null;
}

// Lo que se envía al crear o editar. Los opcionales vacíos van como null para poder vaciarlos.
export interface CuerpoEquipo {
  tipo: string;
  numero?: number;
  numeroSerie: string | null;
  frecuenciaMantenimientoMeses: number | null;
  proximoMantenimiento: string | null;
}

// Mismos límites que las columnas del servidor (servidor/src/equipos/modelo.ts). Aquí solo
// sirven para no dejar escribir de más; quien decide de verdad es el servidor.
export const LARGO_MAX_SERIE = 50;
export const LARGO_MAX_MOTIVO = 500;

type Carga = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'listo' };

interface Inventario {
  equipos: Equipo[];
  tipos: string[];
}

// Pide al servidor la lista de equipos y el catálogo de tipos, a la vez.
async function leerInventario(signal?: AbortSignal): Promise<Respuesta<Inventario>> {
  const [equipos, tipos] = await Promise.all([
    pedir<{ equipos: Equipo[] }>('/api/equipos', { signal }),
    pedir<{ tipos: string[] }>('/api/equipos/tipos', { signal }),
  ]);
  if (!equipos.ok) return equipos;
  if (!tipos.ok) return tipos;
  return { ok: true, datos: { equipos: equipos.datos.equipos, tipos: tipos.datos.tipos } };
}

// Maneja el inventario del servidor. Cada acción devuelve null si salió bien, o el mensaje de
// error para mostrarlo; después de un cambio, la lista se vuelve a pedir al servidor.
export function useEquipos() {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [tipos, setTipos] = useState<string[]>([]);

  const aplicar = useCallback((respuesta: Respuesta<Inventario>) => {
    if (!respuesta.ok) {
      setCarga({ estado: 'error', mensaje: respuesta.error });
      return;
    }
    setEquipos(respuesta.datos.equipos);
    setTipos(respuesta.datos.tipos);
    setCarga({ estado: 'listo' });
  }, []);

  // Al abrir la pantalla se pide el inventario; si se cierra antes de que llegue, se descarta.
  useEffect(() => {
    const control = new AbortController();
    void leerInventario(control.signal).then((respuesta) => {
      if (!control.signal.aborted) aplicar(respuesta);
    });
    return () => control.abort();
  }, [aplicar]);

  const cargar = useCallback(async () => {
    aplicar(await leerInventario());
  }, [aplicar]);

  // Envía un cambio y, si el servidor lo acepta, recarga la lista.
  const enviar = useCallback(
    async (
      ruta: string,
      metodo: 'POST' | 'PATCH' | 'DELETE',
      cuerpo?: unknown,
    ): Promise<string | null> => {
      const respuesta = await pedir(ruta, { metodo, cuerpo });
      if (!respuesta.ok) return respuesta.error;
      await cargar();
      return null;
    },
    [cargar],
  );

  return {
    carga,
    equipos,
    tipos,
    recargar: cargar,
    crear: (cuerpo: CuerpoEquipo) => enviar('/api/equipos', 'POST', cuerpo),
    editar: (id: number, cuerpo: CuerpoEquipo) => enviar(`/api/equipos/${id}`, 'PATCH', cuerpo),
    eliminar: (id: number) => enviar(`/api/equipos/${id}`, 'DELETE'),
    darDeBaja: (id: number, motivo: string) =>
      enviar(`/api/equipos/${id}/baja`, 'POST', { motivo }),
  };
}
