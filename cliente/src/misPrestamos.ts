import { fechaCorta, fechaLarga, nombreDe } from './formato.ts';
import { diasEntre, estadoDe } from './prestamos.ts';
import type { EstadoPrestamo } from './prestamos.ts';

// Lo que entregan las rutas del rol usuario (servidor/src/solicitudes/lecturaUsuario.ts). Las
// fechas son de día: «AAAA-MM-DD», sin hora ni zona.
export interface MiPrestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  // El estado que calculó el servidor con SU «hoy». La pantalla no lo usa para mostrar: calcula el
  // suyo con la fecha de quien mira (estadoDe), como el resto de la aplicación.
  estado: 'activo' | 'vencido' | 'devuelto';
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
  diasDeRetraso: number;
  // Ya pidió más tiempo y espera respuesta: no se ofrece pedirlo otra vez.
  conSolicitudPendiente: boolean;
}

export interface PaginaMisPrestamos {
  prestamos: MiPrestamo[];
  total: number;
  pagina: number;
  paginas: number;
  conteos: { activos: number; vencidos: number; devueltos: number };
}

export interface MiAviso {
  id: number;
  fechaReferencia: string;
  diasDeRetraso: number;
  equipo: { id: number; tipo: string; numero: number };
  prestamoId: number;
}

export interface ListaMisAvisos {
  avisos: MiAviso[];
  total: number;
}

export interface EquipoDisponible {
  id: number;
  tipo: string;
  numero: number;
}

// Cuántas páginas se piden como máximo al juntar todo el historial: es un tope contra un bucle si
// el servidor mintiera sobre `paginas`. Con 20 por página son 500 préstamos de una sola persona.
export const MAX_PAGINAS = 25;

export function urlMisPrestamos(pagina: number): string {
  return `/api/mis-prestamos?pagina=${pagina}`;
}

// Junta las páginas pedidas una tras otra en una sola lista (la primera ya trae los conteos de todo
// el historial). El servidor ordena todo el historial (abiertos primero, luego devueltos), así que
// la unión conserva ese orden. Se piden todas porque una persona tiene pocos préstamos y los
// filtros «Activos» y «Devueltos» necesitan ver el conjunto, no solo una página.
export function unirPaginas(paginas: PaginaMisPrestamos[]): PaginaMisPrestamos {
  const primera = paginas[0];
  return {
    ...primera,
    // Se quita lo repetido por id: si el encargado devuelve un préstamo mientras se piden las
    // páginas, ese préstamo cambia de lugar en el orden del servidor y podría salir en dos.
    // Al revés, uno creado justo mientras se leen puede faltar hasta la siguiente recarga.
    prestamos: [
      ...new Map(
        paginas.flatMap((pagina) => pagina.prestamos).map((prestamo) => [prestamo.id, prestamo]),
      ).values(),
    ],
    pagina: 1,
    paginas: 1,
  };
}

export const FILTROS_MIS_PRESTAMOS = ['todos', 'activos', 'devueltos'] as const;
export type FiltroMisPrestamos = (typeof FILTROS_MIS_PRESTAMOS)[number];

const esFiltro = (valor: string | null): valor is FiltroMisPrestamos =>
  FILTROS_MIS_PRESTAMOS.some((filtro) => filtro === valor);

// El filtro viene de la dirección (?estado=…), que cualquiera puede escribir: lo que no se conozca
// vuelve a «todos».
export function filtroDesdeUrl(valor: string | null): FiltroMisPrestamos {
  return esFiltro(valor) ? valor : 'todos';
}

// La vista de «Mis préstamos» desde la que se abrió un préstamo viaja en `location.state` como
// { lista: "estado=activos" }, para que «Volver» regrese a ella. Devuelve la búsqueda de esa
// dirección ("?estado=activos") o "" si no hay nada que recordar. El estado de navegación es texto
// libre: se pasa por filtroDesdeUrl para no colar nada ajeno.
export function busquedaDeMisPrestamos(estado: unknown): string {
  if (typeof estado !== 'object' || estado === null) return '';
  const lista = (estado as { lista?: unknown }).lista;
  if (typeof lista !== 'string') return '';
  const filtro = filtroDesdeUrl(new URLSearchParams(lista).get('estado'));
  return filtro === 'todos' ? '' : `?estado=${filtro}`;
}

// El préstamo con ese id de la dirección (texto), si es uno de la lista. Un id que no es un entero
// positivo, o que no es de esta persona, da null: el servidor solo entrega los suyos.
export function buscarMiPrestamo(prestamos: MiPrestamo[], id: string): MiPrestamo | null {
  if (!/^[1-9]\d{0,9}$/.test(id)) return null;
  return prestamos.find((prestamo) => prestamo.id === Number(id)) ?? null;
}

export const esAbierto = (prestamo: Pick<MiPrestamo, 'fechaDevolucion'>): boolean =>
  prestamo.fechaDevolucion === null;

// «Activos» son los abiertos (también los vencidos: siguen en tus manos); «Devueltos», los cerrados.
export function filtrarMisPrestamos(
  prestamos: MiPrestamo[],
  filtro: FiltroMisPrestamos,
): MiPrestamo[] {
  if (filtro === 'todos') return prestamos;
  return prestamos.filter((prestamo) => esAbierto(prestamo) === (filtro === 'activos'));
}

// Los números de las pastillas, del historial completo (los trae el servidor).
export function conteosDeFiltros(
  conteos: PaginaMisPrestamos['conteos'],
): Record<FiltroMisPrestamos, number> {
  const activos = conteos.activos + conteos.vencidos;
  return { todos: activos + conteos.devueltos, activos, devueltos: conteos.devueltos };
}

export function estadoDeMiPrestamo(prestamo: MiPrestamo, hoy: string): EstadoPrestamo {
  return estadoDe(prestamo, hoy);
}

// Lo que la persona tiene en las manos ahora: los abiertos, los vencidos primero y luego del que
// vence antes al que vence después.
export function enMisManos(prestamos: MiPrestamo[]): MiPrestamo[] {
  return prestamos
    .filter(esAbierto)
    .sort((a, b) => a.fechaPrevista.localeCompare(b.fechaPrevista) || a.id - b.id);
}

// Cuántos de los abiertos ya pasaron su fecha prevista (con el «hoy» de quien mira).
export function contarVencidos(prestamos: MiPrestamo[], hoy: string): number {
  return enMisManos(prestamos).filter((p) => estadoDeMiPrestamo(p, hoy).tipo === 'tarde').length;
}

export function textoVencidos(cantidad: number): string {
  return cantidad === 1 ? 'Tienes un equipo vencido.' : `Tienes ${cantidad} equipos vencidos.`;
}

// El pie de la etiqueta del equipo en «Mis equipos»: «Lo tienes tú» y cuándo vuelve o venció.
export function pieDeMiEquipo(prestamo: MiPrestamo, hoy: string): string {
  const fecha = fechaCorta(prestamo.fechaPrevista, false);
  return estadoDeMiPrestamo(prestamo, hoy).tipo === 'tarde' ? `venció ${fecha}` : `vuelve ${fecha}`;
}

// La frase bajo el nombre del equipo en «Mis equipos».
export function frasePrestamo(prestamo: MiPrestamo, hoy: string): string {
  const fecha = fechaLarga(prestamo.fechaPrevista);
  if (prestamo.fechaDevolucion !== null) {
    return `Lo devolviste el ${fechaLarga(prestamo.fechaDevolucion, false)}.`;
  }
  return estadoDeMiPrestamo(prestamo, hoy).tipo === 'tarde'
    ? `Debías devolverlo el ${fechaLarga(prestamo.fechaPrevista, false)}. Llévalo al encargado lo antes posible.`
    : `Devuélvelo al encargado a más tardar el ${fecha}.`;
}

// Cuántos días dura el préstamo, de la salida a la fecha prevista.
export function duracionEnDias(
  prestamo: Pick<MiPrestamo, 'fechaSalida' | 'fechaPrevista'>,
): number {
  return diasEntre(prestamo.fechaSalida, prestamo.fechaPrevista);
}

export function urlMiPrestamo(id: number): string {
  return `/mis-prestamos/${id}`;
}

// «Hay 4 equipos que puedes solicitar.»
export function textoDisponibles(cantidad: number): string {
  if (cantidad === 0) return 'Ahora mismo no hay equipos disponibles.';
  return cantidad === 1
    ? 'Hay 1 equipo que puedes solicitar.'
    : `Hay ${cantidad} equipos que puedes solicitar.`;
}

// Quita las tildes y pasa a minúsculas, para que «cámara» se encuentre escribiendo «camara».
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

// La búsqueda de «Disponibles»: por el nombre que ve la persona («Laptop 09») o por el tipo. Lo
// hace el cliente porque la lista ya está completa en pantalla.
export function filtrarDisponibles(
  equipos: EquipoDisponible[],
  busqueda: string,
): EquipoDisponible[] {
  const q = normalizar(busqueda.trim());
  if (q === '') return equipos;
  return equipos.filter((equipo) => normalizar(nombreDe(equipo)).includes(q));
}

// El título y el detalle de un aviso de «Mis avisos»: qué se pasó de fecha y desde cuándo.
export function textoMiAviso(aviso: MiAviso): { titulo: string; detalle: string } {
  const dias = aviso.diasDeRetraso;
  return {
    titulo: `Devuelve ${nombreDe(aviso.equipo)}: venció el ${fechaLarga(aviso.fechaReferencia, false)}`,
    detalle: `${dias} ${dias === 1 ? 'día' : 'días'} tarde. Llévalo al encargado lo antes posible.`,
  };
}
