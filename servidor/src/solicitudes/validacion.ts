import { z } from 'zod';
import { leer, MAX_ENTERO_BD } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';
import { sumarDias } from '../prestamos/modelo.ts';
import {
  DIAS_MARGEN_DESDE,
  ESTADOS_SOLICITUD,
  LARGO_MAX_TEXTO,
  TIPOS_SOLICITUD,
} from './modelo.ts';

// Validación de lo que llega en las rutas de solicitudes, con zod, como la de préstamos. Se revisa
// ANTES de consultar la base; los tipos salen de los propios esquemas.

export const MENSAJE_ORDEN_FECHAS = 'La fecha final debe ser posterior a la inicial';

const MENSAJE_TIPO = `El tipo debe ser ${TIPOS_SOLICITUD.join(' o ')}`;
const MENSAJE_EQUIPO = 'Elige un equipo';
const MENSAJE_PRESTAMO = 'Elige un préstamo';
const MENSAJE_MOTIVO = 'Escribe para qué lo necesitas';
const MENSAJE_MOTIVO_LARGO = `El motivo no puede pasar de ${LARGO_MAX_TEXTO} caracteres`;
const MENSAJE_RESPUESTA = 'Escribe la razón del rechazo';
const MENSAJE_RESPUESTA_LARGA = `La respuesta no puede pasar de ${LARGO_MAX_TEXTO} caracteres`;
const MENSAJE_RESPUESTA_TEXTO = 'La respuesta debe ser un texto';
const MENSAJE_ESTADO = `El estado debe ser ${ESTADOS_SOLICITUD.join(', ')}`;
const MENSAJE_PAGINA = 'La página debe ser un número entero desde 1';
const MENSAJE_FECHA = 'Las fechas deben ser AAAA-MM-DD';

// "AAAA-MM-DD" de una fecha que existe de verdad (rechaza el 2026-02-30).
const fecha = z.iso.date({ error: MENSAJE_FECHA });

const idPositivo = (mensaje: string) =>
  z.number({ error: mensaje }).int(mensaje).min(1, mensaje).max(MAX_ENTERO_BD, mensaje);

const motivo = z
  .string({ error: MENSAJE_MOTIVO })
  .trim()
  .min(1, MENSAJE_MOTIVO)
  .max(LARGO_MAX_TEXTO, MENSAJE_MOTIVO_LARGO);

// Lo que pide quien tiene una cuenta de usuario. La persona NO viene en el cuerpo: sale de la
// cuenta autenticada (ver crearSolicitud).
function esquemaSolicitudNueva(hoyUtc: string) {
  const masAntigua = sumarDias(hoyUtc, -DIAS_MARGEN_DESDE);
  return z.discriminatedUnion(
    'tipo',
    [
      z
        .object({
          tipo: z.literal('equipo'),
          equipoId: idPositivo(MENSAJE_EQUIPO),
          fechaDesde: fecha.refine(
            (dia) => dia >= masAntigua,
            'La fecha inicial no puede ser anterior a hoy',
          ),
          fechaHasta: fecha,
          motivo,
        })
        .refine((datos) => datos.fechaHasta > datos.fechaDesde, {
          message: MENSAJE_ORDEN_FECHAS,
          path: ['fechaHasta'],
        }),
      // La fecha nueva debe ser posterior al vencimiento actual del préstamo; eso se comprueba
      // contra la base, en la misma sentencia que crea la solicitud.
      z.object({
        tipo: z.literal('mas_tiempo'),
        prestamoId: idPositivo(MENSAJE_PRESTAMO),
        // Con una cota: una fecha como 0000-01-01 es válida para zod pero PostgreSQL la rechaza, y
        // eso saldría como un 503. Un préstamo abierto nunca vence antes de ayer sin estar vencido,
        // y alargarlo exige una fecha posterior, así que pedir una anterior a hoy no tiene sentido.
        fechaHasta: fecha.refine(
          (dia) => dia >= masAntigua,
          'La fecha nueva no puede ser anterior a hoy',
        ),
        motivo,
      }),
    ],
    { error: MENSAJE_TIPO },
  );
}

// Responder: al aprobar la respuesta es opcional (un comentario); al rechazar es obligatoria, para
// que quien pidió sepa por qué. Recortada; vacía o solo espacios cuenta como ausente.
const esquemaAprobacion = z.object({
  respuesta: z
    .string({ error: MENSAJE_RESPUESTA_TEXTO })
    .trim()
    .max(LARGO_MAX_TEXTO, MENSAJE_RESPUESTA_LARGA)
    .nullable()
    .optional()
    .transform((texto) => texto || null),
});

const esquemaRechazo = z.object(
  {
    respuesta: z
      .string({ error: MENSAJE_RESPUESTA })
      .trim()
      .min(1, MENSAJE_RESPUESTA)
      .max(LARGO_MAX_TEXTO, MENSAJE_RESPUESTA_LARGA),
  },
  { error: MENSAJE_RESPUESTA },
);

// La página es un entero positivo de hasta 9 cifras; si pasa del final, la ruta devuelve la última.
const pagina = z
  .string({ error: MENSAJE_PAGINA })
  .regex(/^[1-9]\d{0,8}$/, MENSAJE_PAGINA)
  .optional()
  .transform((texto) => (texto === undefined ? 1 : Number(texto)));

const esquemaConsulta = z.object(
  {
    estado: z.enum(ESTADOS_SOLICITUD, { error: MENSAJE_ESTADO }).optional(),
    pagina,
  },
  { error: MENSAJE_PAGINA },
);

const esquemaPagina = z.object({ pagina }, { error: MENSAJE_PAGINA });

export type DatosSolicitudNueva = z.infer<ReturnType<typeof esquemaSolicitudNueva>>;
export type ConsultaSolicitudes = z.infer<typeof esquemaConsulta>;

// `hoyUtc` es la fecha de hoy en UTC ("AAAA-MM-DD"); la ruta la calcula y las pruebas la fijan.
export function validarSolicitudNueva(
  cuerpo: unknown,
  hoyUtc: string,
): Lectura<DatosSolicitudNueva> {
  return leer(esquemaSolicitudNueva(hoyUtc), cuerpo);
}

export function validarAprobacion(cuerpo: unknown): Lectura<{ respuesta: string | null }> {
  return leer(esquemaAprobacion, cuerpo);
}

export function validarRechazo(cuerpo: unknown): Lectura<{ respuesta: string }> {
  return leer(esquemaRechazo, cuerpo);
}

export function validarConsulta(query: unknown): Lectura<ConsultaSolicitudes> {
  return leer(esquemaConsulta, query);
}

export function validarPagina(query: unknown): Lectura<{ pagina: number }> {
  return leer(esquemaPagina, query);
}
