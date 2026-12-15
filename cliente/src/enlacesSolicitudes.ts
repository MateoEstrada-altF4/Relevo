// Los sitios donde las pantallas de consulta del usuario enlazan con las de solicitudes (pedir un
// equipo, pedir más tiempo), que llegan en el PR siguiente (Issue #47). Hasta entonces esas
// direcciones no existen: un botón que lleve a ellas caería en el inicio. Por eso los botones se
// dibujan solo si SOLICITUDES_LISTAS es true.
//
// Para enganchar las pantallas nuevas (#47): poner SOLICITUDES_LISTAS en true, agregar sus rutas a
// navegacion.ts y a CONTENIDO (App.tsx), y ajustar estas dos direcciones si hace falta.
export const SOLICITUDES_LISTAS = false;

// Pedir un equipo, con o sin uno elegido (desde «Disponibles» llega el id del equipo).
export function urlSolicitar(equipoId?: number): string {
  return equipoId === undefined ? '/solicitar' : `/solicitar?equipo=${equipoId}`;
}

// Pedir más tiempo sobre un préstamo propio.
export function urlMasTiempo(prestamoId: number): string {
  return `/mis-prestamos/${prestamoId}/mas-tiempo`;
}
