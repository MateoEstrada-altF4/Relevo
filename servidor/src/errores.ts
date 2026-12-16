import type { ErrorRequestHandler } from 'express';

// Todo lo que tiene que ver con errores vive aquí: el texto de un error cualquiera, el error
// de la base de datos y el manejador final de Express.

export const NO_DISPONIBLE = { error: 'Servicio no disponible' };

// El texto de un error, sea o no un Error de JavaScript (se puede lanzar cualquier cosa).
export function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Un fallo al hablar con PostgreSQL: la base cayó, se agotó la espera, la consulta falló...
// `bd.ts` convierte en este error todo lo que lance la base, y así el manejador final sabe
// que debe responder 503. Conserva el `code` y la `constraint` del error original, porque el
// código que espera un fallo concreto (por ejemplo "correo repetido", 23505) los necesita.
export class ErrorDeBd extends Error {
  readonly code?: string;
  readonly constraint?: string;

  constructor(causa: unknown) {
    super(mensajeDe(causa), { cause: causa });
    this.name = 'ErrorDeBd';
    const origen = typeof causa === 'object' && causa !== null ? causa : {};
    const { code, constraint } = origen as { code?: unknown; constraint?: unknown };
    if (typeof code === 'string') this.code = code;
    if (typeof constraint === 'string') this.constraint = constraint;
  }
}

// Códigos de error de PostgreSQL que el servidor traduce a respuestas propias.
export const VIOLACION_UNICA = '23505';
export const VIOLACION_CHECK = '23514';
export const VIOLACION_LLAVE_FORANEA = '23503';
// «División entre cero»: el aborto a propósito de una sentencia. Una sola sentencia con varios
// `with` es atómica, pero SQL no tiene un «si esto falla, deshaz todo» sin PL/pgSQL; dividir entre
// cero cuando se cumple la condición de abortar hace que PostgreSQL deshaga la sentencia entera.
export const ABORTO_A_PROPOSITO = '22012';

// El código de PostgreSQL de un error (ErrorDeBd lo conserva), o undefined si no trae uno.
export function codigoDe(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

// Los errores del cuerpo de la petición que sabemos explicar, por código de estado. Para
// responder uno nuevo basta añadir una línea aquí: el código solo se escribe una vez.
export const MENSAJES_ERROR: Record<number, string> = {
  400: 'Datos inválidos',
  413: 'Datos demasiado grandes',
  415: 'Formato de datos no soportado',
};

// El último middleware de la aplicación. Express 5 le entrega los errores de cualquier ruta,
// también los de las funciones async, y los convierte en respuestas JSON en lugar de la
// página HTML con la traza que Express entrega por defecto:
// - la base de datos no responde → 503;
// - el cuerpo de la petición no sirve (JSON roto, demasiado grande...) → 400, 413 o 415;
// - cualquier otro error es un fallo nuestro → 500 sin detalles para quien llama.
export const manejarErrores: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  // Un interbloqueo (40P01) o un fallo de serialización (40001): PostgreSQL abortó UNA de dos
  // sentencias que se esperaban a la vez, y no cambió nada. Es seguro repetir la petición.
  if (error instanceof ErrorDeBd && (error.code === '40P01' || error.code === '40001')) {
    res.status(409).json({ error: 'Otra persona estaba cambiando lo mismo. Intenta de nuevo' });
    return;
  }
  if (error instanceof ErrorDeBd) {
    console.error('No se pudo completar la operación con la base de datos:', error.message);
    res.status(503).json(NO_DISPONIBLE);
    return;
  }
  const estado = (error as { status?: number }).status;
  const mensaje = estado === undefined ? undefined : MENSAJES_ERROR[estado];
  if (estado !== undefined && mensaje !== undefined) {
    res.status(estado).json({ error: mensaje });
    return;
  }
  console.error('Error no controlado:', error);
  res.status(500).json({ error: 'Error interno' });
};
