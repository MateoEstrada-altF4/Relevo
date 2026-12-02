import { z } from 'zod';
import { leer, MAX_ENTERO_BD } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';
import {
  ESTADOS_EQUIPO,
  LARGO_MAX_DESCRIPCION,
  LARGO_MAX_MOTIVO,
  LARGO_MAX_SERIE,
  LARGO_MAX_TIPO,
  MAX_FRECUENCIA_MESES,
} from './modelo.ts';

// Toda la validación de lo que llega en una petición de equipos (cuerpo y filtros) vive aquí,
// escrita con zod, igual que la de cuentas (auth/validacion.ts). Se revisa ANTES de consultar
// la base. Los tipos de los datos ya validados salen de los propios esquemas (z.infer), así
// que el esquema es la única fuente de verdad: un campo nuevo no puede quedarse sin su tipo.

const MENSAJE_TIPO = 'El tipo de equipo no es válido';
const MENSAJE_TIPO_OBLIGATORIO = 'El tipo de equipo es obligatorio';
const MENSAJE_NUMERO = 'El número debe ser un entero mayor que 0';
const MENSAJE_SERIE = `El número de serie debe tener entre 1 y ${LARGO_MAX_SERIE} caracteres`;
const MENSAJE_FRECUENCIA = `La frecuencia de mantenimiento debe ser de 1 a ${MAX_FRECUENCIA_MESES} meses`;
const MENSAJE_FECHA = 'Las fechas de mantenimiento deben ser AAAA-MM-DD';
const MENSAJE_MOTIVO = `El motivo de la baja es obligatorio (máximo ${LARGO_MAX_MOTIVO} caracteres)`;

// También lo usan las rutas, cuando es la base la que detecta las fechas al revés.
export const MENSAJE_ORDEN_FECHAS = 'El próximo mantenimiento debe ser posterior al último';

// El tipo se limpia de espacios. Al crear es obligatorio; al editar, opcional.
const tipo = z
  .string({
    error: (problema) => (problema.input === undefined ? MENSAJE_TIPO_OBLIGATORIO : MENSAJE_TIPO),
  })
  .trim()
  .min(1, MENSAJE_TIPO)
  .max(LARGO_MAX_TIPO, MENSAJE_TIPO);

// z.iso.date() exige "AAAA-MM-DD" y que la fecha exista de verdad: rechaza el 2026-02-30 y
// el 29 de febrero de un año que no es bisiesto.
const fecha = z.iso.date({ error: MENSAJE_FECHA });

// Los campos opcionales que comparten crear y editar. Un campo ausente se omite; un campo con
// null (donde se permite) significa "dejarlo vacío".
const camposOpcionales = {
  tipo: tipo.optional(),
  numero: z
    .number({ error: MENSAJE_NUMERO })
    .int(MENSAJE_NUMERO)
    .min(1, MENSAJE_NUMERO)
    .max(MAX_ENTERO_BD, MENSAJE_NUMERO)
    .optional(),
  numeroSerie: z
    .string({ error: MENSAJE_SERIE })
    .trim()
    .min(1, MENSAJE_SERIE)
    .max(LARGO_MAX_SERIE, MENSAJE_SERIE)
    .nullable()
    .optional(),
  frecuenciaMantenimientoMeses: z
    .number({ error: MENSAJE_FRECUENCIA })
    .int(MENSAJE_FRECUENCIA)
    .min(1, MENSAJE_FRECUENCIA)
    .max(MAX_FRECUENCIA_MESES, MENSAJE_FRECUENCIA)
    .nullable()
    .optional(),
  ultimoMantenimiento: fecha.nullable().optional(),
  proximoMantenimiento: fecha.nullable().optional(),
};

// Si llegan las dos fechas, la próxima tiene que ir después de la última. Las fechas
// "AAAA-MM-DD" se pueden comparar como texto.
function fechasEnOrden(datos: {
  ultimoMantenimiento?: string | null;
  proximoMantenimiento?: string | null;
}): boolean {
  const { ultimoMantenimiento: ultimo, proximoMantenimiento: proximo } = datos;
  return !(ultimo && proximo && proximo <= ultimo);
}
const ORDEN_FECHAS = { message: MENSAJE_ORDEN_FECHAS, path: ['proximoMantenimiento'] };

const esquemaEquipoNuevo = z
  .object({ ...camposOpcionales, tipo })
  .refine(fechasEnOrden, ORDEN_FECHAS);

const esquemaCambiosEquipo = z
  .object(camposOpcionales)
  .refine(fechasEnOrden, ORDEN_FECHAS)
  .refine((cambios) => Object.keys(cambios).length > 0, 'No hay nada que cambiar');

export type DatosEquipoNuevo = z.infer<typeof esquemaEquipoNuevo>;
export type CambiosEquipo = z.infer<typeof esquemaCambiosEquipo>;

// El motivo de una baja es obligatorio y no puede ser solo espacios (lo exige también la base).
const esquemaMotivoBaja = z.object({
  motivo: z
    .string({ error: MENSAJE_MOTIVO })
    .trim()
    .min(1, MENSAJE_MOTIVO)
    .max(LARGO_MAX_MOTIVO, MENSAJE_MOTIVO),
});

const MENSAJE_FECHA_MANTENIMIENTO = 'La fecha del mantenimiento debe ser AAAA-MM-DD';
const MENSAJE_FECHA_FUTURA = 'La fecha del mantenimiento no puede ser futura';
const MENSAJE_DESCRIPCION = `La descripción es obligatoria (máximo ${LARGO_MAX_DESCRIPCION} caracteres)`;

const esquemaMantenimiento = z.object({
  fecha: z.iso.date({ error: MENSAJE_FECHA_MANTENIMIENTO }),
  descripcion: z
    .string({ error: MENSAJE_DESCRIPCION })
    .trim()
    .min(1, MENSAJE_DESCRIPCION)
    .max(LARGO_MAX_DESCRIPCION, MENSAJE_DESCRIPCION),
});

export type DatosMantenimiento = z.infer<typeof esquemaMantenimiento>;

// Un mantenimiento que se registra ya se hizo, así que su fecha no puede ser futura. Se deja un día
// de margen: el servidor cuenta el día en UTC y quien registra puede estar en una zona donde ya es
// "mañana" (Guatemala va seis horas detrás: de noche, su hoy local es el mañana de UTC).
// `ahora` se puede pasar para probarlo con una hora fija.
export function validarMantenimiento(
  cuerpo: unknown,
  ahora: Date = new Date(),
): Lectura<DatosMantenimiento> {
  const lectura = leer(esquemaMantenimiento, cuerpo);
  if ('error' in lectura) return lectura;
  const limite = new Date(ahora.getTime() + 86_400_000).toISOString().slice(0, 10);
  return lectura.datos.fecha > limite ? { error: MENSAJE_FECHA_FUTURA } : lectura;
}

// Filtros de la lista: ?tipo= es un texto (no se repite); ?estado= uno de los estados.
const esquemaFiltros = z.object({
  tipo: z.string({ error: 'El filtro de tipo no es válido' }).optional(),
  estado: z
    .enum(ESTADOS_EQUIPO, { error: `El estado debe ser uno de: ${ESTADOS_EQUIPO.join(', ')}` })
    .optional(),
});

export type FiltrosEquipos = z.infer<typeof esquemaFiltros>;

export function validarEquipoNuevo(cuerpo: unknown): Lectura<DatosEquipoNuevo> {
  return leer(esquemaEquipoNuevo, cuerpo);
}

export function validarCambiosEquipo(cuerpo: unknown): Lectura<CambiosEquipo> {
  return leer(esquemaCambiosEquipo, cuerpo);
}

export function validarMotivoBaja(cuerpo: unknown): Lectura<string> {
  const lectura = leer(esquemaMotivoBaja, cuerpo);
  return 'error' in lectura ? lectura : { datos: lectura.datos.motivo };
}

export function validarFiltros(consulta: unknown): Lectura<FiltrosEquipos> {
  return leer(esquemaFiltros, consulta);
}
