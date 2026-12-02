import { z } from 'zod';
import { leer, MAX_ENTERO_BD } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';
import {
  DIAS_ATRAS_SALIDA,
  ESTADOS_LISTA,
  LARGO_MAX_NOMBRE,
  LARGO_MAX_NOTA,
  sumarDias,
} from './modelo.ts';

// Validación de lo que llega en una petición de préstamos, con zod, igual que la de equipos.
// Se revisa ANTES de consultar la base; los tipos salen de los propios esquemas.

export const MENSAJE_ORDEN_FECHAS = 'La fecha prevista debe ser posterior a la salida';
export const MENSAJE_VENTANA_SALIDA = `La salida debe ser de hoy o de los últimos ${DIAS_ATRAS_SALIDA} días`;

const MENSAJE_EQUIPO = 'Elige un equipo';
const MENSAJE_PERSONA = 'Escribe quién recibe el equipo';
const MENSAJE_NOMBRE_LARGO = `El nombre no puede pasar de ${LARGO_MAX_NOMBRE} caracteres`;
const MENSAJE_NOTA = `La nota no puede pasar de ${LARGO_MAX_NOTA} caracteres`;
const MENSAJE_MOTIVO = `El motivo no puede pasar de ${LARGO_MAX_NOTA} caracteres`;
const MENSAJE_MOTIVO_OBLIGATORIO = 'Escribe el motivo';

// "AAAA-MM-DD" de una fecha que existe de verdad (rechaza el 2026-02-30).
const fecha = z.iso.date({ error: 'Las fechas deben ser AAAA-MM-DD' });

// El nombre se recorta y sus espacios repetidos se juntan, sin tocar las mayúsculas: así se
// guarda como lo escribieron. Que "ana pérez" y "Ana Pérez" sean la misma persona lo decide
// la base (su nombre es único sin distinguir mayúsculas).
const persona = z
  .string({ error: MENSAJE_PERSONA })
  .transform((texto) => texto.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, MENSAJE_PERSONA).max(LARGO_MAX_NOMBRE, MENSAJE_NOMBRE_LARGO));

// Texto opcional (nota o motivo): recortado, y vacío o ausente equivale a null.
function textoOpcional(mensaje: string) {
  return z
    .string({ error: mensaje })
    .trim()
    .max(LARGO_MAX_NOTA, mensaje)
    .nullable()
    .transform((texto) => texto || null);
}

function esquemaPrestamoNuevo(hoyUtc: string) {
  // El servidor no sabe en qué zona horaria está quien registra, así que su "hoy" puede ser un
  // día distinto. Se acepta un día de margen a cada lado; el formulario limita la ventana exacta.
  const desde = sumarDias(hoyUtc, -(DIAS_ATRAS_SALIDA + 1));
  const hasta = sumarDias(hoyUtc, 1);
  return z
    .object({
      equipoId: z
        .number({ error: MENSAJE_EQUIPO })
        .int(MENSAJE_EQUIPO)
        .min(1, MENSAJE_EQUIPO)
        .max(MAX_ENTERO_BD, MENSAJE_EQUIPO),
      persona,
      // Las fechas "AAAA-MM-DD" se pueden comparar como texto.
      fechaSalida: fecha.refine((dia) => dia >= desde && dia <= hasta, MENSAJE_VENTANA_SALIDA),
      fechaPrevista: fecha,
      nota: textoOpcional(MENSAJE_NOTA)
        .optional()
        .transform((nota) => nota ?? null),
    })
    .refine((datos) => datos.fechaPrevista > datos.fechaSalida, {
      message: MENSAJE_ORDEN_FECHAS,
      path: ['fechaPrevista'],
    });
}

// Corregir un préstamo: la fecha prevista y/o la nota. Un campo ausente no cambia; la nota en
// null o en blanco se vacía. La fecha nueva no tiene límite hacia atrás (corregir sirve para
// arreglar registros); que siga siendo posterior a la salida lo comprueba la base.
const esquemaCorreccion = z
  .object({
    fechaPrevista: fecha.optional(),
    nota: textoOpcional(MENSAJE_NOTA).optional(),
    motivo: textoOpcional(MENSAJE_MOTIVO)
      .optional()
      .transform((motivo) => motivo ?? null),
  })
  .refine(
    (cambios) => cambios.fechaPrevista !== undefined || cambios.nota !== undefined,
    'No hay nada que corregir',
  );

// Eliminar un préstamo: el motivo es obligatorio porque queda en la auditoría (la base también
// lo exige). Se recorta, y vacío o solo espacios cuenta como ausente.
const esquemaEliminacion = z.object(
  {
    motivo: z
      .string({ error: MENSAJE_MOTIVO_OBLIGATORIO })
      .trim()
      .min(1, MENSAJE_MOTIVO_OBLIGATORIO)
      .max(LARGO_MAX_NOTA, MENSAJE_MOTIVO),
  },
  { error: MENSAJE_MOTIVO_OBLIGATORIO },
);

// Devolver un préstamo: la fecha (hasta mañana UTC, por la zona de quien registra; que no sea
// anterior a la salida lo impone la base) y unas observaciones opcionales ("cómo volvió").
const MENSAJE_FECHA_DEVOLUCION = 'Elige la fecha de devolución';
const MENSAJE_FUTURA = 'La devolución no puede ser de una fecha futura';
const MENSAJE_OBSERVACIONES = `Las observaciones no pueden pasar de ${LARGO_MAX_NOTA} caracteres`;

function esquemaDevolucion(hoyUtc: string) {
  const hasta = sumarDias(hoyUtc, 1);
  return z.object(
    {
      fechaDevolucion: fecha.refine((dia) => dia <= hasta, MENSAJE_FUTURA),
      observaciones: textoOpcional(MENSAJE_OBSERVACIONES)
        .optional()
        .transform((texto) => texto ?? null),
    },
    { error: MENSAJE_FECHA_DEVOLUCION },
  );
}

// Lo que llega en la dirección de GET /api/prestamos. Todo es opcional; "hoy" es la fecha de quien
// mira (de ella depende qué está vencido) y se acepta con un día de margen sobre el hoy UTC del
// servidor, como las demás fechas. La página es un entero positivo; si pasa del final, la ruta
// devuelve la última.
const MENSAJE_ESTADO = `El estado debe ser ${ESTADOS_LISTA.join(', ')}`;
const MENSAJE_PAGINA = 'La página debe ser un número entero desde 1';
const MENSAJE_BUSQUEDA = `La búsqueda no puede pasar de ${LARGO_MAX_NOTA} caracteres`;
const MENSAJE_HOY = 'La fecha de hoy debe ser AAAA-MM-DD y cercana a la del servidor';

function esquemaConsulta(hoyUtc: string) {
  const desde = sumarDias(hoyUtc, -1);
  const hasta = sumarDias(hoyUtc, 1);
  return z.object(
    {
      estado: z
        .enum(ESTADOS_LISTA, { error: MENSAJE_ESTADO })
        .optional()
        .transform((estado) => estado ?? 'todos'),
      q: z
        .string({ error: MENSAJE_BUSQUEDA })
        .trim()
        .max(LARGO_MAX_NOTA, MENSAJE_BUSQUEDA)
        .optional()
        .transform((texto) => texto ?? ''),
      // Hasta 9 cifras: cabe en un entero y deja pasar "999" sin aceptar números absurdos.
      pagina: z
        .string({ error: MENSAJE_PAGINA })
        .regex(/^[1-9]\d{0,8}$/, MENSAJE_PAGINA)
        .optional()
        .transform((texto) => (texto === undefined ? 1 : Number(texto))),
      hoy: z
        .string({ error: MENSAJE_HOY })
        .pipe(fecha.refine((dia) => dia >= desde && dia <= hasta, MENSAJE_HOY))
        .optional()
        .transform((dia) => dia ?? hoyUtc),
    },
    { error: MENSAJE_PAGINA },
  );
}

export type DatosPrestamoNuevo = z.infer<ReturnType<typeof esquemaPrestamoNuevo>>;
export type DatosDevolucion = z.infer<ReturnType<typeof esquemaDevolucion>>;
export type ConsultaPrestamos = z.infer<ReturnType<typeof esquemaConsulta>>;
export type CorreccionPrestamo = z.infer<typeof esquemaCorreccion>;

// `hoyUtc` es la fecha de hoy en UTC ("AAAA-MM-DD"); la ruta la calcula y las pruebas la fijan.
export function validarPrestamoNuevo(cuerpo: unknown, hoyUtc: string): Lectura<DatosPrestamoNuevo> {
  return leer(esquemaPrestamoNuevo(hoyUtc), cuerpo);
}

export function validarCorreccion(cuerpo: unknown): Lectura<CorreccionPrestamo> {
  return leer(esquemaCorreccion, cuerpo);
}

export function validarEliminacion(cuerpo: unknown): Lectura<{ motivo: string }> {
  return leer(esquemaEliminacion, cuerpo);
}

export function validarDevolucion(cuerpo: unknown, hoyUtc: string): Lectura<DatosDevolucion> {
  return leer(esquemaDevolucion(hoyUtc), cuerpo);
}

export function validarConsulta(query: unknown, hoyUtc: string): Lectura<ConsultaPrestamos> {
  return leer(esquemaConsulta(hoyUtc), query);
}
