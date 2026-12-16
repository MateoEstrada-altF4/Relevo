import { fechaCorta, fechaLarga, nombreDe } from './formato.ts';
import { sumarDias } from './prestamos.ts';

// Todo lo que las pantallas de solicitudes (pedir un equipo, pedir más tiempo, mis solicitudes y
// atender solicitudes) calculan sin tocar React ni la red: formas de lo que entrega el servidor,
// validación previa del formulario, textos y la lectura de los errores. Así se prueba con valores
// sueltos (pruebas/solicitudes.test.ts). Quien decide de verdad es el servidor
// (servidor/src/solicitudes/); lo de aquí solo evita viajes inútiles y explica bien los errores.

export type TipoSolicitud = 'equipo' | 'mas_tiempo';
export type EstadoSolicitud = 'en_revision' | 'aprobada' | 'rechazada';

// Una solicitud tal como la entrega GET /api/solicitudes. Las fechas de día («AAAA-MM-DD») no
// llevan hora ni zona; las marcas de tiempo viajan en UTC (ISO) y solo se convierten al mostrarlas.
export interface Solicitud {
  id: number;
  tipo: TipoSolicitud;
  estado: EstadoSolicitud;
  persona: { id: number; nombre: string };
  // El equipo pedido, o el del préstamo que se quiere alargar.
  equipo: { id: number; tipo: string; numero: number };
  // Solo en «mas_tiempo»: el préstamo y su vencimiento de ahora.
  prestamo: { id: number; fechaPrevista: string } | null;
  fechaDesde: string | null;
  fechaHasta: string;
  motivo: string;
  respuesta: string | null;
  respondidaPor: string | null;
  respondidaEn: string | null;
  creadoEn: string;
}

export interface PaginaSolicitudes {
  solicitudes: Solicitud[];
  total: number;
  pagina: number;
  paginas: number;
  // Cuántas hay de cada estado entre las que la persona puede ver, sin filtro.
  conteos: { enRevision: number; aprobadas: number; rechazadas: number };
}

// Límite del servidor (servidor/src/solicitudes/modelo.ts) para el motivo y la respuesta; si allí
// cambia, se cambia aquí.
export const LARGO_MAX_TEXTO = 500;

// --- La lista y sus filtros -------------------------------------------------------------------

export const FILTROS_SOLICITUDES = ['todas', 'en_revision', 'aprobadas', 'rechazadas'] as const;
export type FiltroSolicitudes = (typeof FILTROS_SOLICITUDES)[number];

// El valor de ?estado= del servidor que corresponde a cada filtro (todas = sin filtro).
const ESTADO_DEL_FILTRO: Record<Exclude<FiltroSolicitudes, 'todas'>, EstadoSolicitud> = {
  en_revision: 'en_revision',
  aprobadas: 'aprobada',
  rechazadas: 'rechazada',
};

export interface VistaSolicitudes {
  filtro: FiltroSolicitudes;
  pagina: number;
}

const esFiltro = (valor: string | null): valor is FiltroSolicitudes =>
  FILTROS_SOLICITUDES.some((filtro) => filtro === valor);

// Lee la vista de la dirección (?estado=…&pagina=…), que cualquiera puede escribir: lo que venga
// mal escrito vuelve al valor por defecto. Cada pantalla tiene el suyo: el usuario empieza viendo
// «todas»; el encargado, lo que espera respuesta.
export function vistaSolicitudesDesdeUrl(
  params: URLSearchParams,
  porDefecto: FiltroSolicitudes,
): VistaSolicitudes {
  const filtro = params.get('estado');
  const pagina = params.get('pagina') ?? '';
  return {
    filtro: esFiltro(filtro) ? filtro : porDefecto,
    pagina: /^[1-9]\d{0,8}$/.test(pagina) ? Number(pagina) : 1,
  };
}

// Los parámetros que escriben una vista; lo que coincide con el valor por defecto no se escribe.
export function parametrosDeVistaSolicitudes(
  vista: VistaSolicitudes,
  porDefecto: FiltroSolicitudes,
): URLSearchParams {
  const params = new URLSearchParams();
  if (vista.filtro !== porDefecto) params.set('estado', vista.filtro);
  if (vista.pagina > 1) params.set('pagina', String(vista.pagina));
  return params;
}

export function urlSolicitudes(vista: VistaSolicitudes): string {
  const params = new URLSearchParams();
  if (vista.filtro !== 'todas') params.set('estado', ESTADO_DEL_FILTRO[vista.filtro]);
  params.set('pagina', String(vista.pagina));
  return `/api/solicitudes?${params}`;
}

// Los números de las pastillas, del conjunto completo (los trae el servidor).
export function conteosDeFiltros(
  conteos: PaginaSolicitudes['conteos'],
): Record<FiltroSolicitudes, number> {
  return {
    todas: conteos.enRevision + conteos.aprobadas + conteos.rechazadas,
    en_revision: conteos.enRevision,
    aprobadas: conteos.aprobadas,
    rechazadas: conteos.rechazadas,
  };
}

// Lo que anuncia el lector de pantalla junto a «Solicitudes» en la barra del encargado.
export function textoContadorSolicitudes(total: number): string {
  if (total === 0) return 'Solicitudes';
  return `Solicitudes, ${total} en revisión`;
}

// --- Textos -----------------------------------------------------------------------------------

export const NOMBRE_TIPO: Record<TipoSolicitud, string> = {
  equipo: 'Solicitud de equipo',
  mas_tiempo: 'Más tiempo',
};

export const NOMBRE_ESTADO: Record<EstadoSolicitud, string> = {
  en_revision: 'En revisión',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
};

// «9 al 12 nov 2026». Si las dos fechas caen en el mismo mes se junta el mes; si no, se dice cada
// una. Sin año cuando `conAnio` es false (la bandeja del encargado, como en el boceto).
export function rangoDeFechas(desde: string, hasta: string, conAnio = true): string {
  const [anioD, mesD, diaD] = desde.split('-');
  const [anioH, mesH] = hasta.split('-');
  if (anioD === anioH && mesD === mesH) {
    const fin = fechaCorta(hasta, conAnio);
    return `${Number(diaD)} al ${fin}`;
  }
  if (anioD === anioH) return `${fechaCorta(desde, false)} al ${fechaCorta(hasta, conAnio)}`;
  return `${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
}

// La línea de fechas de una solicitud para quien la pidió.
export function fechasDeMiSolicitud(solicitud: Solicitud): string {
  if (solicitud.tipo === 'equipo' && solicitud.fechaDesde !== null) {
    return rangoDeFechas(solicitud.fechaDesde, solicitud.fechaHasta);
  }
  return `Devolverlo el ${fechaCorta(solicitud.fechaHasta)}`;
}

// La frase de la tarjeta de «Mis solicitudes»: en qué quedó.
export function fraseDeMiSolicitud(solicitud: Solicitud): string {
  switch (solicitud.estado) {
    case 'en_revision':
      return 'El encargado la está revisando.';
    case 'aprobada': {
      const quien = solicitud.respondidaPor ? ` por ${solicitud.respondidaPor}` : '';
      return `Aprobada${quien}.${solicitud.respuesta ? ` ${solicitud.respuesta}` : ''}`;
    }
    case 'rechazada':
      return solicitud.respuesta ?? 'Rechazada.';
  }
}

// La línea de la bandeja del encargado: qué pide la persona y para qué. Mientras está en revisión
// el préstamo todavía vence en la fecha de ahora, y el cambio se ve «en vez de» esa; ya
// respondida, el préstamo puede haber cambiado, así que solo se dice lo que se pidió.
export function pedidoDeLaBandeja(solicitud: Solicitud): string {
  const motivo = solicitud.motivo;
  if (solicitud.tipo === 'equipo' && solicitud.fechaDesde !== null) {
    return `Del ${rangoDeFechas(solicitud.fechaDesde, solicitud.fechaHasta, false)}. ${motivo}`;
  }
  const nueva = fechaCorta(solicitud.fechaHasta, false);
  if (solicitud.estado === 'en_revision' && solicitud.prestamo !== null) {
    return `Pide devolverlo el ${nueva} en vez del ${fechaCorta(solicitud.prestamo.fechaPrevista, false)}. ${motivo}`;
  }
  return `Pidió devolverlo el ${nueva}. ${motivo}`;
}

// --- Pedir un equipo / pedir más tiempo (validación previa y cuerpo de la petición) -------------

export interface DatosSolicitudEquipo {
  equipoId: number | null;
  desde: string;
  hasta: string;
  motivo: string;
}

// El primer problema del formulario de «Solicitar equipo», o null si se puede enviar. Los mismos
// textos que el servidor, para que el mensaje no cambie según quién lo detecte.
export function problemaDeSolicitudEquipo(datos: DatosSolicitudEquipo, hoy: string): string | null {
  if (datos.equipoId === null) return 'Elige un equipo';
  if (datos.desde === '' || datos.hasta === '') return 'Escribe las dos fechas';
  if (datos.desde < hoy) return 'La fecha inicial no puede ser anterior a hoy';
  if (datos.hasta <= datos.desde) return 'La fecha final debe ser posterior a la inicial';
  return problemaDeMotivo(datos.motivo, 'Escribe para qué lo necesitas');
}

export function cuerpoSolicitudEquipo(datos: DatosSolicitudEquipo) {
  return {
    tipo: 'equipo',
    equipoId: datos.equipoId,
    fechaDesde: datos.desde,
    fechaHasta: datos.hasta,
    motivo: datos.motivo.trim(),
  };
}

export interface DatosMasTiempo {
  fechaHasta: string;
  motivo: string;
}

// Lo mismo para «Pedir más tiempo». `vencimiento` es la fecha prevista de ahora del préstamo: la
// nueva debe ser posterior.
export function problemaDeMasTiempo(datos: DatosMasTiempo, vencimiento: string): string | null {
  if (datos.fechaHasta === '') return 'Escribe la nueva fecha de devolución';
  if (datos.fechaHasta <= vencimiento) {
    return `La fecha nueva debe ser posterior al vencimiento actual (${fechaLarga(vencimiento, false)})`;
  }
  return problemaDeMotivo(datos.motivo, 'Escribe por qué necesitas más tiempo');
}

export function cuerpoMasTiempo(prestamoId: number, datos: DatosMasTiempo) {
  return {
    tipo: 'mas_tiempo',
    prestamoId,
    fechaHasta: datos.fechaHasta,
    motivo: datos.motivo.trim(),
  };
}

function problemaDeMotivo(motivo: string, siVacio: string): string | null {
  const limpio = motivo.trim();
  if (limpio === '') return siVacio;
  if (limpio.length > LARGO_MAX_TEXTO) {
    return `El motivo no puede pasar de ${LARGO_MAX_TEXTO} caracteres`;
  }
  return null;
}

// Primera y última fecha que deja elegir el formulario de un equipo: desde hoy, y «hasta» desde el
// día siguiente a la salida elegida.
export function minimoDeHasta(desde: string, hoy: string): string {
  return sumarDias(desde === '' || desde < hoy ? hoy : desde, 1);
}

// --- «Solicitud enviada» ----------------------------------------------------------------------

// Lo que la pantalla de «Solicitud enviada» necesita saber de lo que se acaba de pedir. Viaja en
// `location.state` (ver useMarcaDeNavegacion): se ve una sola vez, justo después de enviar.
export interface MarcaEnviada {
  tipo: TipoSolicitud;
  // El nombre que ve la persona («Monitor 02»).
  equipo: string;
  // Solo en un equipo: desde cuándo lo pidió.
  desde: string | null;
  hasta: string;
  // Solo en más tiempo: el vencimiento de ahora, que sigue valiendo mientras se responde.
  vence: string | null;
}

export function esMarcaEnviada(valor: unknown): valor is MarcaEnviada {
  if (typeof valor !== 'object' || valor === null) return false;
  const marca = valor as Record<string, unknown>;
  const esFecha = (dato: unknown): dato is string =>
    typeof dato === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dato);
  return (
    (marca.tipo === 'equipo' || marca.tipo === 'mas_tiempo') &&
    typeof marca.equipo === 'string' &&
    (marca.desde === null || esFecha(marca.desde)) &&
    esFecha(marca.hasta) &&
    (marca.vence === null || esFecha(marca.vence))
  );
}

export function marcaDeEnviada(solicitud: Solicitud): MarcaEnviada {
  return {
    tipo: solicitud.tipo,
    equipo: nombreDe(solicitud.equipo),
    desde: solicitud.fechaDesde,
    hasta: solicitud.fechaHasta,
    vence: solicitud.prestamo?.fechaPrevista ?? null,
  };
}

// «Pediste Monitor 02 del 9 al 12 de noviembre. Todavía no está reservado: el encargado debe
// aprobarlo.» (o, para más tiempo, que la fecha de ahora sigue valiendo).
export function fraseDeEnviada(marca: MarcaEnviada): string {
  if (marca.tipo === 'equipo' && marca.desde !== null) {
    return `Pediste ${marca.equipo} del ${rangoLargo(marca.desde, marca.hasta)}. Todavía no está reservado: el encargado debe aprobarlo.`;
  }
  const vence =
    marca.vence === null
      ? ''
      : ` Mientras tanto, tu fecha sigue siendo el ${fechaLarga(marca.vence, false)}.`;
  return `Pediste más tiempo para ${marca.equipo}: devolverlo el ${fechaLarga(marca.hasta, false)}. El encargado debe aprobarlo.${vence}`;
}

// «9 al 12 de noviembre», o «28 de octubre al 2 de noviembre» si cruza de mes.
function rangoLargo(desde: string, hasta: string): string {
  const mismoMes = desde.slice(0, 7) === hasta.slice(0, 7);
  return mismoMes
    ? `${Number(desde.slice(8))} al ${fechaLarga(hasta, false)}`
    : `${fechaLarga(desde, false)} al ${fechaLarga(hasta, false)}`;
}

// --- Responder (encargado) --------------------------------------------------------------------

// Por qué falló aprobar o rechazar, según el código que manda el servidor (servidor/src/solicitudes/
// rutas.ts: responderProblema). Con eso la pantalla decide qué hacer, y el texto lo trae el propio
// error del servidor:
//   - 'ya-respondida': otra persona se adelantó; la lista se recarga y la tarjeta desaparece.
//   - 'no-aprobable': el equipo ya no está libre, las fechas pasaron… La solicitud sigue en
//     revisión y el encargado puede rechazarla explicando por qué.
//   - 'cambio': la solicitud cambió justo mientras se respondía; basta con intentarlo otra vez.
//   - 'no-existe': ya no hay tal solicitud (404).
//   - 'otro': cualquier otro error (400, sin conexión…).
export type FalloAlResponder = 'ya-respondida' | 'no-aprobable' | 'cambio' | 'no-existe' | 'otro';

export function codigoDeError(cuerpo: unknown): string | null {
  if (typeof cuerpo !== 'object' || cuerpo === null) return null;
  const codigo = (cuerpo as { codigo?: unknown }).codigo;
  return typeof codigo === 'string' ? codigo : null;
}

export function falloAlResponder(estado: number, cuerpo: unknown): FalloAlResponder {
  if (estado === 404) return 'no-existe';
  if (estado !== 409) return 'otro';
  switch (codigoDeError(cuerpo)) {
    case 'YA_RESPONDIDA':
      return 'ya-respondida';
    case 'CAMBIO':
      return 'cambio';
    default:
      return 'no-aprobable';
  }
}

// Lo que se confirma tras aprobar.
export function avisoDeAprobada(solicitud: Solicitud): string {
  const equipo = nombreDe(solicitud.equipo);
  if (solicitud.tipo === 'equipo') {
    return `Aprobaste ${equipo} para ${solicitud.persona.nombre}: ya es un préstamo.`;
  }
  return `Aprobaste más tiempo para ${equipo} (${solicitud.persona.nombre}): vence el ${fechaCorta(solicitud.fechaHasta)}.`;
}

export function avisoDeRechazada(solicitud: Solicitud): string {
  return `Rechazaste la solicitud de ${solicitud.persona.nombre} (${nombreDe(solicitud.equipo)}).`;
}

// El préstamo al que lleva una solicitud ya aprobada: el creado (equipo) o el alargado (más tiempo).
export function prestamoDeAprobada(solicitud: Solicitud, prestamoId: number | null): number | null {
  return prestamoId ?? solicitud.prestamo?.id ?? null;
}

// El motivo de una respuesta, validado como lo hace el servidor al rechazar.
export function problemaDeRechazo(respuesta: string): string | null {
  const limpia = respuesta.trim();
  if (limpia === '') return 'Escribe la razón del rechazo';
  if (limpia.length > LARGO_MAX_TEXTO) {
    return `La respuesta no puede pasar de ${LARGO_MAX_TEXTO} caracteres`;
  }
  return null;
}
