// Los sitios donde las pantallas de consulta del usuario enlazan con las de solicitudes (pedir un
// equipo, pedir más tiempo). SOLICITUDES_LISTAS apaga esos botones mientras esas pantallas no
// existan: un botón que lleve a una dirección sin ruta caería en el inicio. Desde el Issue #47 las
// pantallas existen y el interruptor está en true; se deja como la única palabra que decide si se
// ofrecen.
export const SOLICITUDES_LISTAS = true;

// Pedir un equipo, con o sin uno elegido (desde «Disponibles» llega el id del equipo). Vive dentro de
// la sección «Disponibles» (como en el boceto: la barra la deja marcada).
export function urlSolicitar(equipoId?: number): string {
  return equipoId === undefined
    ? '/disponibles/solicitar'
    : `/disponibles/solicitar?equipo=${equipoId}`;
}

// Pedir más tiempo sobre un préstamo propio: la ventana se abre sobre el préstamo.
export function urlMasTiempo(prestamoId: number): string {
  return `/mis-prestamos/${prestamoId}/mas-tiempo`;
}

// Las solicitudes del usuario, y la pantalla que confirma que se envió una.
export const URL_MIS_SOLICITUDES = '/mis-solicitudes';
export const URL_SOLICITUD_ENVIADA = '/mis-solicitudes/enviada';
