import { z } from 'zod';
import { leer, MAX_ENTERO_BD } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';
import { ACCIONES_AUDITORIA } from './modelo.ts';

// Lo que llega en la dirección de GET /api/auditoria. Todo es opcional. `registro` es el id del
// registro afectado (un equipo, un préstamo, una cuenta): sirve para preguntar «¿qué le pasó a
// este?», y `accion` dice a qué tabla se refiere ese id. La página es un entero positivo; si pasa
// del final, la ruta devuelve la última.
const MENSAJE_ACCION = `La acción debe ser una de: ${ACCIONES_AUDITORIA.join(', ')}`;
const MENSAJE_REGISTRO = 'El registro debe ser un número entero desde 1';
const MENSAJE_PAGINA = 'La página debe ser un número entero desde 1';

const esquemaConsulta = z.object(
  {
    accion: z.enum(ACCIONES_AUDITORIA, { error: MENSAJE_ACCION }).optional(),
    registro: z
      .string({ error: MENSAJE_REGISTRO })
      .regex(/^[1-9]\d{0,9}$/, MENSAJE_REGISTRO)
      .refine((texto) => Number(texto) <= MAX_ENTERO_BD, MENSAJE_REGISTRO)
      .optional()
      .transform((texto) => (texto === undefined ? undefined : Number(texto))),
    // Hasta 9 cifras: cabe en un entero y deja pasar "999" sin aceptar números absurdos.
    pagina: z
      .string({ error: MENSAJE_PAGINA })
      .regex(/^[1-9]\d{0,8}$/, MENSAJE_PAGINA)
      .optional()
      .transform((texto) => (texto === undefined ? 1 : Number(texto))),
  },
  { error: MENSAJE_PAGINA },
);

export type ConsultaAuditoria = z.infer<typeof esquemaConsulta>;

export function validarConsulta(consulta: unknown): Lectura<ConsultaAuditoria> {
  return leer(esquemaConsulta, consulta);
}
