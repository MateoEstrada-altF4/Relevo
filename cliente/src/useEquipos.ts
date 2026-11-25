import { useCallback, useEffect, useState } from 'react';
import { mensajeDeError, SIN_RESPUESTA } from './useSesion.ts';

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
}

// Lo que se envía al crear o editar. Los opcionales vacíos van como null para poder vaciarlos.
export interface CuerpoEquipo {
  tipo: string;
  numero?: number;
  numeroSerie: string | null;
  frecuenciaMantenimientoMeses: number | null;
  proximoMantenimiento: string | null;
}

type Carga = { estado: 'cargando' } | { estado: 'error'; mensaje: string } | { estado: 'listo' };

const JSON_HEADERS = { 'content-type': 'application/json' };

interface Inventario {
  equipos: Equipo[];
  tipos: string[];
}

// Pide al servidor la lista de equipos y el catálogo de tipos. Lanza un Error con el mensaje
// del servidor si responde con un error; un TypeError (de fetch) si no responde.
async function leerInventario(signal?: AbortSignal): Promise<Inventario> {
  const [respuestaEquipos, respuestaTipos] = await Promise.all([
    fetch('/api/equipos', { signal }),
    fetch('/api/equipos/tipos', { signal }),
  ]);
  if (!respuestaEquipos.ok) throw new Error(await mensajeDeError(respuestaEquipos));
  if (!respuestaTipos.ok) throw new Error(await mensajeDeError(respuestaTipos));
  const { equipos } = (await respuestaEquipos.json()) as { equipos: Equipo[] };
  const { tipos } = (await respuestaTipos.json()) as { tipos: string[] };
  return { equipos, tipos };
}

// Maneja el inventario del servidor. Cada acción devuelve null si salió bien, o el mensaje de
// error para mostrarlo; después de un cambio, la lista se vuelve a pedir al servidor.
export function useEquipos() {
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' });
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [tipos, setTipos] = useState<string[]>([]);

  const aplicar = useCallback((inventario: Inventario) => {
    setEquipos(inventario.equipos);
    setTipos(inventario.tipos);
    setCarga({ estado: 'listo' });
  }, []);

  const fallar = useCallback((error: unknown) => {
    // Un TypeError de fetch significa que el servidor no respondió.
    const mensaje = error instanceof TypeError ? SIN_RESPUESTA : (error as Error).message;
    setCarga({ estado: 'error', mensaje });
  }, []);

  // Al abrir la pantalla se pide el inventario; si se cierra antes de que llegue, se descarta.
  useEffect(() => {
    const control = new AbortController();
    leerInventario(control.signal)
      .then((inventario) => {
        if (!control.signal.aborted) aplicar(inventario);
      })
      .catch((error: unknown) => {
        if (!control.signal.aborted) fallar(error);
      });
    return () => control.abort();
  }, [aplicar, fallar]);

  const cargar = useCallback(async () => {
    try {
      aplicar(await leerInventario());
    } catch (error) {
      fallar(error);
    }
  }, [aplicar, fallar]);

  // Envía un cambio y, si el servidor lo acepta, recarga la lista.
  const enviar = useCallback(
    async (ruta: string, metodo: string, cuerpo?: unknown): Promise<string | null> => {
      try {
        const respuesta = await fetch(ruta, {
          method: metodo,
          headers: cuerpo === undefined ? undefined : JSON_HEADERS,
          body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        });
        if (!respuesta.ok) return await mensajeDeError(respuesta);
        await cargar();
        return null;
      } catch {
        return SIN_RESPUESTA;
      }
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
