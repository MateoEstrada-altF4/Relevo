// Las llamadas del cliente al servidor pasan por aquí: los encabezados JSON, la traducción de
// los errores a un mensaje para la persona y el caso "el servidor no respondió" se escriben una
// sola vez. Es también donde se detecta una sesión vencida, para cualquier ruta.

export const SIN_RESPUESTA = 'Sin respuesta del servidor';
export const RESPUESTA_INESPERADA = 'Respuesta inesperada del servidor';

// En un error, "estado" es el código HTTP (0 si no hubo respuesta o no se pudo leer) y "cuerpo" es
// el JSON que mandó el servidor (si mandó uno), por si trae más datos.
export type Respuesta<T> =
  { ok: true; datos: T } | { ok: false; error: string; estado: number; cuerpo?: unknown };

interface Opciones {
  metodo?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  cuerpo?: unknown;
  signal?: AbortSignal;
}

// Quienes quieren enterarse de que la sesión venció (useSesion, para volver al login).
// pedir() no sabe nada de React: solo avisa, y cada oyente decide qué hacer.
const oyentesSesionVencida = new Set<() => void>();

// Registra un oyente y devuelve la función para dejar de escuchar (útil en un useEffect).
export function alVencerLaSesion(oyente: () => void): () => void {
  oyentesSesionVencida.add(oyente);
  return () => oyentesSesionVencida.delete(oyente);
}

// Traduce la respuesta de error del servidor a un mensaje para la persona.
// Si es un 401 con el código SIN_SESION, avisa además de que la sesión venció. No basta con
// el 401: el servidor también lo usa para un login o una contraseña actual incorrectos, y en
// esos casos hay que mostrar el mensaje en el formulario, no echar a la persona.
// Devuelve también el cuerpo JSON tal como llegó: algunos errores traen más que el mensaje (un
// 409 al registrar un préstamo dice quién se adelantó), y la pantalla que lo sepa leer lo usa.
async function mensajeDeError(
  respuesta: Response,
): Promise<{ error: string; estado: number; cuerpo?: unknown }> {
  const estado = respuesta.status;
  if (estado === 503) return { error: 'El servidor no está disponible', estado };
  try {
    const cuerpo = (await respuesta.json()) as { error?: string; codigo?: string };
    if (estado === 401 && cuerpo.codigo === 'SIN_SESION') {
      for (const oyente of oyentesSesionVencida) oyente();
    }
    return { error: cuerpo.error || 'No se pudo completar la operación', estado, cuerpo };
  } catch {
    // El cuerpo no era JSON: solo el mensaje genérico.
    return { error: 'No se pudo completar la operación', estado };
  }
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
    return { ok: false, error: SIN_RESPUESTA, estado: 0 };
  }
  if (!respuesta.ok) return { ok: false, ...(await mensajeDeError(respuesta)) };
  // Leer el cuerpo también puede fallar: la conexión se corta a la mitad, o algo que no es este
  // servidor (un proxy, el servidor de desarrollo) responde 200 con una página HTML. Sin este
  // try, el error escaparía y la pantalla se quedaría esperando para siempre.
  try {
    const texto = await respuesta.text();
    return { ok: true, datos: (texto ? JSON.parse(texto) : null) as T };
  } catch {
    return { ok: false, error: RESPUESTA_INESPERADA, estado: 0 };
  }
}
