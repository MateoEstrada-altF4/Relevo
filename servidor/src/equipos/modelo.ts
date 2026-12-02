// Lo que define a un equipo y lo que cabe en sus columnas (ver el esquema). Lo usan la
// validación, la capa de datos y las rutas: cada valor se escribe una sola vez, así que un
// límite que cambia, cambia en un solo lugar.

export const ESTADOS_EQUIPO = ['disponible', 'prestado', 'en_mantenimiento', 'de_baja'] as const;
export type EstadoEquipo = (typeof ESTADOS_EQUIPO)[number];

export const LARGO_MAX_TIPO = 30;
export const LARGO_MAX_SERIE = 50;
export const LARGO_MAX_MOTIVO = 500;
export const LARGO_MAX_DESCRIPCION = 500; // qué se le hizo al equipo en un mantenimiento
export const MAX_FRECUENCIA_MESES = 1200; // 100 años: cualquier valor mayor es casi seguro un error
