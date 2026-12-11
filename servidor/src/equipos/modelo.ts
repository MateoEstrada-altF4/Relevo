// Lo que define a un equipo y lo que cabe en sus columnas (ver el esquema). Lo usan la
// validación, la capa de datos y las rutas: cada valor se escribe una sola vez, así que un
// límite que cambia, cambia en un solo lugar.

// Un objeto `as const` hace el papel del enum que se propuso en la revisión: da nombres
// (EstadoEquipo.DISPONIBLE) y el tipo con la unión de los valores. No se usa `enum` porque
// el proyecto compila con `erasableSyntaxOnly` y Node ejecuta los .ts quitando solo los tipos;
// un `enum` genera código y ahí falla.
export const EstadoEquipo = {
  DISPONIBLE: 'disponible',
  PRESTADO: 'prestado',
  EN_MANTENIMIENTO: 'en_mantenimiento',
  DE_BAJA: 'de_baja',
} as const;
export type EstadoEquipo = (typeof EstadoEquipo)[keyof typeof EstadoEquipo];
export const ESTADOS_EQUIPO = Object.values(EstadoEquipo);

export const LARGO_MAX_TIPO = 30;
export const LARGO_MAX_SERIE = 50;
export const LARGO_MAX_MOTIVO = 500;
export const LARGO_MAX_DESCRIPCION = 500; // qué se le hizo al equipo en un mantenimiento
export const MAX_FRECUENCIA_MESES = 1200; // 100 años: cualquier valor mayor es casi seguro un error
