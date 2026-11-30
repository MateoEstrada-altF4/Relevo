// Las llamadas del cliente al servidor pasan por aquí: los encabezados JSON, la traducción de
// los errores a un mensaje para la persona y el caso "el servidor no respondió" se escriben una
// sola vez. Es también el lugar donde se tratará una sesión vencida (un 401 en cualquier ruta),
// pendiente en su propio issue.

export const SIN_RESPUESTA = 'Sin respuesta del servidor';
export const RESPUESTA_INESPERADA = 'Respuesta inesperada del servidor';

export type Respuesta<T> = { ok: true; datos: T } | { ok: false; error: string };

interface Opciones {
  metodo?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  cuerpo?: unknown;
  signal?: AbortSignal;
}

// Traduce la respuesta de error del servidor a un mensaje para la persona.
async function mensajeDeError(respuesta: Response): Promise<string> {
  if (respuesta.status === 503) return 'El servidor no está disponible';
  try {
    const cuerpo = (await respuesta.json()) as { error?: string };
    if (cuerpo.error) return cuerpo.error;
  } catch {
    // El cuerpo no era JSON: se usa el mensaje genérico de abajo.
  }
  return 'No se pudo completar la operación';
}

// Hace la petición y nunca lanza: devuelve los datos, o el mensaje de error listo para mostrar.
// Una respuesta sin cuerpo (204) da datos null.
export async function pedir<T>(
  ruta: string,
  { metodo = 'GET', cuerpo, signal }: Opciones = {},
): Promise<Respuesta<T>> {
  let respuesta: Response;
  try {
    respuesta = await fetch(ruta, {
      method: metodo,
      headers: cuerpo === undefined ? undefined : { 'content-type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal,
    });
  } catch {
    // fetch solo falla así cuando no hubo respuesta: sin red, servidor apagado o cancelada.
    return { ok: false, error: SIN_RESPUESTA };
  }
  if (!respuesta.ok) return { ok: false, error: await mensajeDeError(respuesta) };
  // Leer el cuerpo también puede fallar: la conexión se corta a la mitad, o algo que no es este
  // servidor (un proxy, el servidor de desarrollo) responde 200 con una página HTML. Sin este
  // try, el error escaparía y la pantalla se quedaría esperando para siempre.
  try {
    const texto = await respuesta.text();
    return { ok: true, datos: (texto ? JSON.parse(texto) : null) as T };
  } catch {
    return { ok: false, error: RESPUESTA_INESPERADA };
  }
}
