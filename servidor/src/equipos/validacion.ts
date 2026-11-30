import { z } from 'zod';
import { leer } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';
import type { CambiosEquipo, DatosEquipoNuevo } from './datos.ts';

// Toda la validación de lo que llega en el cuerpo de una petición de equipos vive aquí, escrita
// con zod, igual que la de cuentas (auth/validacion.ts). Se revisa ANTES de consultar la base.

// Lo que cabe en las columnas de la base (ver el esquema).
const MAX_ENTERO = 2_147_483_647;
const LARGO_MAX_TIPO = 30;
const LARGO_MAX_SERIE = 50;
const LARGO_MAX_MOTIVO = 500;
const MAX_FRECUENCIA_MESES = 1200; // 100 años: cualquier valor mayor es casi seguro un error

const MENSAJE_TIPO = 'El tipo de equipo no es válido';
const MENSAJE_TIPO_OBLIGATORIO = 'El tipo de equipo es obligatorio';
const MENSAJE_NUMERO = 'El número debe ser un entero mayor que 0';
const MENSAJE_SERIE = `El número de serie debe tener entre 1 y ${LARGO_MAX_SERIE} caracteres`;
const MENSAJE_FRECUENCIA = `La frecuencia de mantenimiento debe ser de 1 a ${MAX_FRECUENCIA_MESES} meses`;
const MENSAJE_FECHA = 'Las fechas de mantenimiento deben ser AAAA-MM-DD';
const MENSAJE_ORDEN_FECHAS = 'El próximo mantenimiento debe ser posterior al último';
const MENSAJE_MOTIVO = `El motivo de la baja es obligatorio (máximo ${LARGO_MAX_MOTIVO} caracteres)`;

// "AAAA-MM-DD" y que exista de verdad: el 2026-02-30 se rechaza.
function esFecha(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

// El tipo se limpia de espacios. Al crear es obligatorio; al editar, opcional.
const tipo = z
  .string({
    error: (problema) => (problema.input === undefined ? MENSAJE_TIPO_OBLIGATORIO : MENSAJE_TIPO),
  })
  .trim()
  .min(1, MENSAJE_TIPO)
  .max(LARGO_MAX_TIPO, MENSAJE_TIPO);

const fecha = z.string({ error: MENSAJE_FECHA }).refine(esFecha, MENSAJE_FECHA);

// Los campos opcionales que comparten crear y editar. Un campo ausente se omite; un campo con
// null (donde se permite) significa "dejarlo vacío".
const camposOpcionales = {
  tipo: tipo.optional(),
  numero: z
    .number({ error: MENSAJE_NUMERO })
    .int(MENSAJE_NUMERO)
    .min(1, MENSAJE_NUMERO)
    .max(MAX_ENTERO, MENSAJE_NUMERO)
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
function fechasEnOrden(datos: CambiosEquipo): boolean {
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

// El motivo de una baja es obligatorio y no puede ser solo espacios (lo exige también la base).
const esquemaMotivoBaja = z.object({
  motivo: z
    .string({ error: MENSAJE_MOTIVO })
    .trim()
    .min(1, MENSAJE_MOTIVO)
    .max(LARGO_MAX_MOTIVO, MENSAJE_MOTIVO),
});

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
