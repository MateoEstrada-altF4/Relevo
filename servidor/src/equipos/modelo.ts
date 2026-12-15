// Lo que define a un equipo y lo que cabe en sus columnas (ver el esquema). Lo usan la
// validación, la capa de datos y las rutas: cada valor se escribe una sola vez, así que un
// límite que cambia, cambia en un solo lugar.

// Los estados que puede tener un equipo. Con un `enum` los nombres (EstadoEquipo.DISPONIBLE) son
// el único camino: un texto suelto como 'disponible' ya no compila donde se espera un estado.
// El valor de cada miembro es el texto que guarda la columna `estado`.
export enum EstadoEquipo {
  DISPONIBLE = 'disponible',
  PRESTADO = 'prestado',
  EN_MANTENIMIENTO = 'en_mantenimiento',
  DE_BAJA = 'de_baja',
}
export const ESTADOS_EQUIPO = Object.values(EstadoEquipo);

export const LARGO_MAX_TIPO = 30;
export const LARGO_MAX_SERIE = 50;
export const LARGO_MAX_MOTIVO = 500;
export const LARGO_MAX_DESCRIPCION = 500; // qué se le hizo al equipo en un mantenimiento
export const MAX_FRECUENCIA_MESES = 1200; // 100 años: cualquier valor mayor es casi seguro un error
