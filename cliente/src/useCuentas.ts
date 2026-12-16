import { useCallback } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { CambiosCuenta, Cuenta, DatosCuentaNueva } from './cuentas.ts';
import { useCarga } from './useCarga.ts';

async function leerCuentas(signal: AbortSignal): Promise<Respuesta<Cuenta[]>> {
  const respuesta = await pedir<{ usuarios: Cuenta[] }>('/api/usuarios', { signal });
  return respuesta.ok ? { ok: true, datos: respuesta.datos.usuarios } : respuesta;
}

// Maneja las cuentas del servidor. Cada acción devuelve null si salió bien, o el mensaje de error
// para mostrarlo; después de un cambio, la lista se vuelve a pedir. Con un 409 también (otra
// persona cambió la cuenta mientras la ventana estaba abierta), para no seguir ofreciendo algo
// que ya no cabe.
export function useCuentas() {
  const { carga, recargar } = useCarga(leerCuentas);

  const enviar = useCallback(
    async (ruta: string, metodo: 'POST' | 'PATCH', cuerpo: unknown): Promise<string | null> => {
      const respuesta = await pedir(ruta, { metodo, cuerpo });
      if (!respuesta.ok) {
        if (respuesta.estado === 409) await recargar();
        return respuesta.error;
      }
      await recargar();
      return null;
    },
    [recargar],
  );

  return {
    carga,
    recargar,
    crear: (datos: DatosCuentaNueva) => enviar('/api/usuarios', 'POST', datos),
    cambiar: (id: number, cambios: CambiosCuenta) =>
      enviar(`/api/usuarios/${id}`, 'PATCH', cambios),
  };
}
