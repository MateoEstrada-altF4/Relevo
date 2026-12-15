// Lo que define a una solicitud y cabe en sus columnas (ver el esquema, tabla `solicitud`). Lo usan
// la validación, la capa de datos y las rutas.

export const TIPOS_SOLICITUD = ['equipo', 'mas_tiempo'] as const;
export type TipoSolicitud = (typeof TIPOS_SOLICITUD)[number];

// Los estados de una solicitud (el CHECK de `solicitud.estado`). Solo `en_revision` se puede responder.
export const ESTADOS_SOLICITUD = ['en_revision', 'aprobada', 'rechazada'] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

// El motivo y la respuesta caben en TEXT, pero se limitan como la nota de un préstamo.
export const LARGO_MAX_TEXTO = 500;
// Cuántas solicitudes (o préstamos propios) trae cada página de una lista.
export const TAMANO_PAGINA = 20;
// Cuántos días atrás puede empezar lo que se pide: el servidor y quien pide pueden estar en zonas
// horarias distintas, así que se acepta un día de margen sobre el «hoy» UTC.
export const DIAS_MARGEN_DESDE = 1;
