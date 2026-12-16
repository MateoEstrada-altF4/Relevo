import { z } from 'zod';
import { leer } from '../validacion.ts';
import type { Lectura } from '../validacion.ts';

// Lo que llega en las rutas de la revisión diaria: la hora y la zona horaria a guardar, y la
// página de la lista de ejecuciones.

const MENSAJE_HORA = 'La hora debe ser HH:MM, de 00:00 a 23:59';
const MENSAJE_ZONA = 'La zona horaria no es válida (por ejemplo: America/Guatemala)';
// La columna es VARCHAR(50).
const LARGO_MAX_ZONA = 50;

// El texto de una zona IANA tal como se escribió, o null si no sirve. El reloj de la revisión
// (reloj.ts) calcula la hora local con Intl, así que una zona que Intl no entiende dejaría la
// revisión sin correr nunca. Además se descarta lo que no sea un nombre «Región/Ciudad» o «UTC»:
// Intl acepta desfases como «+05:00», pero PostgreSQL los lee al revés (como POSIX) y la revisión
// contaría mal el día.
//
// Aquí NO se devuelve el nombre que da Intl (`resolvedOptions().timeZone`): para algunas zonas es
// el nombre viejo («Asia/Calcutta», «Europe/Kiev») y PostgreSQL solo tiene el nuevo
// («Asia/Kolkata», «Europe/Kyiv»). La ortografía canónica la toma la base al guardar (ver
// guardarConfiguracion), que es de donde lee la revisión.
export function zonaIana(texto: string): string | null {
  if (!/^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/i.test(texto)) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: texto });
    return texto;
  } catch {
    return null;
  }
}

const esquemaConfiguracion = z.object({
  hora: z.string({ error: MENSAJE_HORA }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, MENSAJE_HORA),
  zonaHoraria: z
    .string({ error: MENSAJE_ZONA })
    .trim()
    .max(LARGO_MAX_ZONA, MENSAJE_ZONA)
    .transform((texto, contexto) => {
      const zona = zonaIana(texto);
      if (zona === null) contexto.addIssue({ code: 'custom', message: MENSAJE_ZONA });
      return zona ?? texto;
    }),
});

export type DatosConfiguracion = z.infer<typeof esquemaConfiguracion>;

export function validarConfiguracion(cuerpo: unknown): Lectura<DatosConfiguracion> {
  return leer(esquemaConfiguracion, cuerpo);
}

const MENSAJE_PAGINA = 'La página debe ser un número entero desde 1';

const esquemaConsultaEjecuciones = z.object(
  {
    // Hasta 9 cifras: cabe en un entero y deja pasar «999» sin aceptar números absurdos.
    pagina: z
      .string({ error: MENSAJE_PAGINA })
      .regex(/^[1-9]\d{0,8}$/, MENSAJE_PAGINA)
      .optional()
      .transform((texto) => (texto === undefined ? 1 : Number(texto))),
  },
  { error: MENSAJE_PAGINA },
);

export function validarConsultaEjecuciones(consulta: unknown): Lectura<{ pagina: number }> {
  return leer(esquemaConsultaEjecuciones, consulta);
}
