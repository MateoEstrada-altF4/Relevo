import { useCallback, useEffect, useState } from 'react';
import { alVencerLaSesion, pedir } from './api.ts';

export type Rol = 'encargado' | 'administrador' | 'usuario';

export const NOMBRE_ROL: Record<Rol, string> = {
  encargado: 'Encargado',
  administrador: 'Administrador',
  usuario: 'Usuario',
};

export interface UsuarioSesion {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
}

// Cuerpo que devuelven POST /api/auth/login y GET /api/auth/yo.
interface RespuestaSesion {
  usuario: UsuarioSesion;
  debeCambiarPassword: boolean;
}

// `vencida` marca que se llegó al login porque la sesión venció con la pantalla abierta, para
// avisar a la persona de por qué tiene que volver a entrar.
export type Sesion =
  | { estado: 'cargando' }
  | { estado: 'sin-sesion'; vencida?: true }
  | ({ estado: 'activa' } & RespuestaSesion);

// Mismos límites que aplica el servidor. Aquí solo sirven para avisar antes de enviar;
// quien decide de verdad es el servidor.
export const LARGO_PASSWORD = { min: 10, max: 128 } as const;

// Qué pasa con la sesión cuando el servidor avisa que venció. Solo una sesión activa puede
// vencer: al abrir la página sin cookie, /api/auth/yo también responde 401 y eso no es un
// vencimiento (se devuelve el mismo objeto, y React no vuelve a dibujar).
export function sesionTrasVencer(sesion: Sesion): Sesion {
  return sesion.estado === 'activa' ? { estado: 'sin-sesion', vencida: true } : sesion;
}

const NO_SE_CERRO_LA_SESION = 'No se pudo cerrar la sesión. Inténtalo de nuevo';

// Lee la sesión actual: 200 con la cuenta, o null si no hay sesión (o el servidor no responde).
async function consultarSesion(signal?: AbortSignal): Promise<RespuestaSesion | null> {
  const respuesta = await pedir<RespuestaSesion>('/api/auth/yo', { signal });
  return respuesta.ok ? respuesta.datos : null;
}

// Maneja la sesión del navegador. La cookie la pone y la lee el servidor: el cliente nunca
// ve el token (es HttpOnly), solo pregunta "¿quién soy?" a /api/auth/yo.
export function useSesion() {
  const [sesion, setSesion] = useState<Sesion>({ estado: 'cargando' });

  const aplicar = useCallback((datos: RespuestaSesion | null) => {
    setSesion(datos ? { estado: 'activa', ...datos } : { estado: 'sin-sesion' });
  }, []);

  // Al abrir la página: si la cookie sigue vigente, se entra sin pedir la contraseña otra vez.
  useEffect(() => {
    const control = new AbortController();

    async function comprobar() {
      const datos = await consultarSesion(control.signal);
      if (!control.signal.aborted) aplicar(datos);
    }

    void comprobar();
    return () => control.abort();
  }, [aplicar]);

  // Si cualquier llamada al servidor responde que no hay sesión, se vuelve al login. Así una
  // pantalla abierta cuando vence la cookie (dura 8 horas) no se queda atascada en el error.
  useEffect(() => alVencerLaSesion(() => setSesion(sesionTrasVencer)), []);

  // Devuelve null si salió bien, o el mensaje de error para mostrarlo.
  const iniciarSesion = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      const respuesta = await pedir<RespuestaSesion>('/api/auth/login', {
        metodo: 'POST',
        cuerpo: { email, password },
      });
      if (!respuesta.ok) return respuesta.error;
      aplicar(respuesta.datos);
      return null;
    },
    [aplicar],
  );

  // Devuelve null si la sesión se cerró, o el mensaje de error para mostrarlo.
  // Decisión: si el servidor no confirma el cierre (no hay red, o responde un error), la sesión
  // SE QUEDA abierta en pantalla y se avisa. Cerrarla en pantalla mientras la cookie sigue
  // vigente sería engañoso: la persona creería que salió y su sesión seguiría viva.
  const cerrarSesion = useCallback(async (): Promise<string | null> => {
    const respuesta = await pedir('/api/auth/logout', { metodo: 'POST' });
    if (!respuesta.ok) return NO_SE_CERRO_LA_SESION;
    aplicar(null);
    return null;
  }, [aplicar]);

  // El servidor entrega una cookie nueva al cambiar la contraseña, así que después se vuelve
  // a leer la sesión para que la pantalla refleje que la contraseña ya no es temporal.
  const cambiarPassword = useCallback(
    async (passwordActual: string, passwordNueva: string): Promise<string | null> => {
      const respuesta = await pedir('/api/auth/cambiar-password', {
        metodo: 'POST',
        cuerpo: { passwordActual, passwordNueva },
      });
      if (!respuesta.ok) return respuesta.error;
      aplicar(await consultarSesion());
      return null;
    },
    [aplicar],
  );

  return { sesion, iniciarSesion, cerrarSesion, cambiarPassword };
}
