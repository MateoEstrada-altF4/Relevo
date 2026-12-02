import { fechaCorta } from './formato.ts';

// Un préstamo tal como lo devuelve el servidor (/api/prestamos). Las fechas son de día:
// "AAAA-MM-DD", sin hora ni zona.
export interface Prestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  persona: string;
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
  // Cómo volvió el equipo y quién registró la devolución; null mientras esté abierto.
  observacionesDevolucion: string | null;
  devolucionRegistradaPor: string | null;
  nota: string | null;
  registradoPor: string;
  creadoEn: string;
}

// La fecha de HOY donde está la persona ("AAAA-MM-DD"). No se usa toISOString(): esa da la
// fecha en UTC, que por la noche ya puede ser mañana.
export function hoyLocal(ahora: Date = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`;
}

// Las cuentas con fechas de día se hacen en UTC: ahí no hay cambios de horario que puedan
// saltarse o repetir un día.
function aUtc(fecha: string): number {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return Date.UTC(anio, mes - 1, dia);
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(aUtc(fecha) + dias * 86_400_000).toISOString().slice(0, 10);
}

// Días de `desde` a `hasta` (negativo si `hasta` es anterior).
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / 86_400_000);
}

export type EstadoPrestamo =
  | { tipo: 'tarde'; dias: number }
  | { tipo: 'hoy' }
  | { tipo: 'quedan'; dias: number }
  | { tipo: 'devuelto' };

// En qué va un préstamo respecto a `hoy` (la fecha local, ver hoyLocal).
export function estadoDe(
  prestamo: Pick<Prestamo, 'fechaPrevista' | 'fechaDevolucion'>,
  hoy: string,
): EstadoPrestamo {
  if (prestamo.fechaDevolucion !== null) return { tipo: 'devuelto' };
  const dias = diasEntre(hoy, prestamo.fechaPrevista);
  if (dias === 0) return { tipo: 'hoy' };
  return dias > 0 ? { tipo: 'quedan', dias } : { tipo: 'tarde', dias: -dias };
}

const diasTexto = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function textoEstado(estado: EstadoPrestamo): string {
  switch (estado.tipo) {
    case 'tarde':
      return `${diasTexto(estado.dias)} tarde`;
    case 'hoy':
      return 'Vence hoy';
    case 'quedan':
      return `${estado.dias === 1 ? 'Queda' : 'Quedan'} ${diasTexto(estado.dias)}`;
    case 'devuelto':
      return 'Devuelto';
  }
}

// Una página de la lista de préstamos (GET /api/prestamos). `total` cuenta lo que cumple el filtro
// y la búsqueda en todas las páginas; `conteos` es de todo el historial, para rotular los filtros.
export interface PaginaPrestamos {
  prestamos: Prestamo[];
  total: number;
  pagina: number;
  paginas: number;
  conteos: { activos: number; vencidos: number; devueltos: number };
}

// Lo que se manda para devolver un préstamo (POST /api/prestamos/:id/devolucion). Las
// observaciones vacías se mandan como texto vacío: el servidor las guarda como null.
export interface DevolucionPrestamo {
  fechaDevolucion: string;
  observaciones: string;
}

export const FILTROS = ['todos', 'activos', 'vencidos', 'devueltos'] as const;
export type FiltroEstado = (typeof FILTROS)[number];

// Lo que la persona eligió ver en la lista: vive en la dirección de la página (?estado=…&q=…
// &pagina=…), así que recargar o volver atrás conserva la vista.
export interface VistaLista {
  estado: FiltroEstado;
  q: string;
  pagina: number;
}

const esFiltro = (valor: string | null): valor is FiltroEstado =>
  FILTROS.some((filtro) => filtro === valor);

// Lee la vista de la dirección. Lo que venga mal escrito (un estado que no existe, una página que
// no es un entero positivo) vuelve al valor por defecto: la dirección la puede escribir cualquiera.
export function vistaDesdeUrl(params: URLSearchParams): VistaLista {
  const estado = params.get('estado');
  const pagina = params.get('pagina') ?? '';
  return {
    estado: esFiltro(estado) ? estado : 'todos',
    q: params.get('q') ?? '',
    pagina: /^[1-9]\d{0,8}$/.test(pagina) ? Number(pagina) : 1,
  };
}

// Los parámetros que escriben una vista; lo que está por defecto no se escribe.
export function parametrosDeVista(vista: VistaLista): URLSearchParams {
  const params = new URLSearchParams();
  if (vista.estado !== 'todos') params.set('estado', vista.estado);
  // El servidor rechaza una búsqueda de más de LARGO_MAX_NOTA caracteres (400): se recorta aquí, para
  // que pegar un texto larguísimo no deje la lista en un error que reintentar no arregla.
  const q = vista.q.trim().slice(0, LARGO_MAX_NOTA);
  if (q !== '') params.set('q', q);
  if (vista.pagina > 1) params.set('pagina', String(vista.pagina));
  return params;
}

// La vista de la lista desde la que se abrió un préstamo viaja en `location.state` como
// { lista: "estado=vencidos&pagina=2" }, para que "Volver" y las salidas del detalle (devolver,
// eliminar) regresen a ella y no a "Todos, página 1". Devuelve la dirección con su búsqueda
// ("?estado=vencidos&pagina=2"), o "" si no hay nada que recordar. Se pasa por vistaDesdeUrl y
// parametrosDeVista: el estado de navegación es texto libre y no debe colar parámetros ajenos.
export function busquedaDeLista(estado: unknown): string {
  if (typeof estado !== 'object' || estado === null) return '';
  const lista = (estado as { lista?: unknown }).lista;
  if (typeof lista !== 'string') return '';
  const params = parametrosDeVista(vistaDesdeUrl(new URLSearchParams(lista))).toString();
  return params === '' ? '' : `?${params}`;
}

// La petición de la lista. Lleva SIEMPRE la fecha de hoy de quien mira: de ella depende qué está
// vencido, y el servidor puede estar en otro día (ver hoyLocal).
export function urlConsulta(vista: VistaLista, hoy: string): string {
  const params = parametrosDeVista(vista);
  params.set('hoy', hoy);
  return `/api/prestamos?${params}`;
}

// Una marca que otra pantalla deja en `location.state` al navegar (por ejemplo, "eliminado"
// con el comprobante). `presente` dice si la clave venía, aunque su valor no sea el esperado:
// de todos modos hay que borrarla del historial. `valor` es null si no venía o si no tiene la
// forma pedida por `valido`.
export function leerMarca<T>(
  estado: unknown,
  clave: string,
  valido: (valor: unknown) => valor is T,
): { presente: boolean; valor: T | null } {
  if (typeof estado !== 'object' || estado === null || !(clave in estado)) {
    return { presente: false, valor: null };
  }
  const crudo = (estado as Record<string, unknown>)[clave];
  return { presente: true, valor: valido(crudo) ? crudo : null };
}

// La dirección de un préstamo en la API. Leer y corregir la usan; el id va codificado porque
// llega de la URL de la página y podría traer cualquier cosa.
export function urlPrestamo(id: number | string): string {
  return `/api/prestamos/${encodeURIComponent(String(id))}`;
}

// Quién se adelantó al registrar: el préstamo abierto que ganó la carrera por el equipo. Llega
// en el 409 de POST /api/prestamos (creadoEn en ISO, con hora UTC).
export interface ConflictoPrestamo {
  prestamoId: number;
  persona: string;
  registradoPor: string;
  creadoEn: string;
}

// Saca el conflicto del cuerpo de un error. Si falta o viene con otra forma (otro servidor, una
// versión vieja), devuelve null y la pantalla muestra el mensaje de siempre.
export function leerConflicto(cuerpo: unknown): ConflictoPrestamo | null {
  if (typeof cuerpo !== 'object' || cuerpo === null) return null;
  const conflicto = (cuerpo as { conflicto?: unknown }).conflicto;
  if (typeof conflicto !== 'object' || conflicto === null) return null;
  const { prestamoId, persona, registradoPor, creadoEn } = conflicto as Record<string, unknown>;
  if (
    typeof prestamoId !== 'number' ||
    typeof persona !== 'string' ||
    typeof registradoPor !== 'string' ||
    typeof creadoEn !== 'string'
  ) {
    return null;
  }
  return { prestamoId, persona, registradoPor, creadoEn };
}

// El código con que el servidor marca el 400 de un equipo que ya no existe (se borró mientras la
// pantalla seguía abierta). Es un 400 porque el dato inválido viene en el cuerpo, no en la URL.
// Se compara el código y no el mensaje, para que el texto pueda cambiar sin romper la regla.
export const CODIGO_EQUIPO_NO_EXISTE = 'EQUIPO_NO_EXISTE';

// ¿Este error de POST /api/prestamos indica que la lista de equipos que se ve ya quedó vieja?
// Sí con un 409 (alguien se adelantó, el equipo pasó a mantenimiento o baja, o se devolvió
// después de la salida: ese último recarga de más, pero es inofensivo) y con el equipo borrado.
// No con un dato mal escrito (400), un fallo de red (0) ni un error del servidor (500):
// ahí la lista sigue siendo válida y recargarla solo estorba. `cuerpo` es el JSON del error.
export function listaVieja(estado: number, cuerpo: unknown): boolean {
  if (estado === 409) return true;
  if (estado !== 400 || typeof cuerpo !== 'object' || cuerpo === null) return false;
  return (cuerpo as { codigo?: unknown }).codigo === CODIGO_EQUIPO_NO_EXISTE;
}

// Hace cuánto pasó algo, en palabras: "hace unos segundos", "hace 3 minutos" o, pasada una
// hora, el día y la hora LOCALES. Si el reloj de quien mira va atrasado y la diferencia sale
// negativa, cuenta como "hace unos segundos".
export function haceCuanto(desde: string, ahora: Date = new Date()): string {
  const momento = new Date(desde);
  const segundos = (ahora.getTime() - momento.getTime()) / 1000;
  if (segundos < 60) return 'hace unos segundos';
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return minutos === 1 ? 'hace 1 minuto' : `hace ${minutos} minutos`;
  const dos = (n: number) => String(n).padStart(2, '0');
  const hora = `${dos(momento.getHours())}:${dos(momento.getMinutes())}`;
  return `el ${fechaCorta(hoyLocal(momento))} a las ${hora}`;
}

// Lo que se envía al corregir un préstamo abierto (PATCH).
export interface CorreccionPrestamo {
  fechaPrevista: string;
  nota: string | null;
  motivo: string | null;
}

// Número del comprobante: el id del préstamo con al menos cuatro cifras. Antes de guardar
// todavía no hay número.
export function comprobante(id: number | null): string {
  return id === null ? 'PR-····' : `PR-${String(id).padStart(4, '0')}`;
}

// Límites del servidor (servidor/src/prestamos/modelo.ts), copiados aquí en un solo sitio. El
// formulario los usa para no dejar escribir de más y en sus textos de ayuda; quien decide de
// verdad es el servidor. Si uno cambia allí, se cambia aquí.
export const LARGO_MAX_NOMBRE = 100;
// Vale para la nota y para el motivo de una corrección.
export const LARGO_MAX_NOTA = 500;
// Cuántos días atrás puede ser la salida (anotar tarde un préstamo que ya ocurrió).
export const DIAS_ATRAS_SALIDA = 7;
// Duración que propone el formulario.
const DIAS_POR_DEFECTO = 7;

// Fechas que el formulario deja elegir como salida: de hace DIAS_ATRAS_SALIDA días a hoy.
export function ventanaSalida(hoy: string): { min: string; max: string } {
  return { min: sumarDias(hoy, -DIAS_ATRAS_SALIDA), max: hoy };
}

export function fechasIniciales(hoy: string): { salida: string; prevista: string } {
  return { salida: hoy, prevista: sumarDias(hoy, DIAS_POR_DEFECTO) };
}
