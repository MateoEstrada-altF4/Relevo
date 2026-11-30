import { z } from 'zod';

// Lo que comparten las validaciones de cuentas (auth/validacion.ts) y de equipos
// (equipos/validacion.ts): cómo se lee un cuerpo con un esquema de zod y qué se devuelve.

export type Lectura<T> = { datos: T } | { error: string };

// El mayor valor de una columna INTEGER de PostgreSQL. Un número o un id más grande no cabe en
// la base, así que se rechaza antes de consultarla.
export const MAX_ENTERO_BD = 2_147_483_647;

// Revisa un cuerpo con un esquema, sin tocar la base ni Express, así que se prueba con valores
// sueltos. Devuelve los datos ya limpios o el mensaje de lo primero que está mal. Un cuerpo que
// no es un objeto (texto, null, lista) se trata como uno vacío: falla en el primer campo.
export function leer<T>(esquema: z.ZodType<T>, cuerpo: unknown): Lectura<T> {
  const objeto = typeof cuerpo === 'object' && cuerpo !== null && !Array.isArray(cuerpo);
  const resultado = esquema.safeParse(objeto ? cuerpo : {});
  if (resultado.success) return { datos: resultado.data };
  return { error: resultado.error.issues[0]?.message ?? 'Datos inválidos' };
}
