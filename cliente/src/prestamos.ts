import { nombreDe } from './formato.ts';

// Un préstamo tal como lo devuelve el servidor (/api/prestamos). Las fechas son de día:
// "AAAA-MM-DD", sin hora ni zona.
export interface Prestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  persona: string;
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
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

// Para buscar sin que importen mayúsculas ni acentos: "Pérez" y "perez" coinciden.
function simple(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

// ¿El préstamo coincide con lo que se escribió en el buscador (equipo o persona)?
export function coincide(prestamo: Prestamo, busqueda: string): boolean {
  return simple(`${nombreDe(prestamo.equipo)} ${prestamo.persona}`).includes(simple(busqueda));
}

// La dirección de un préstamo en la API. Leer y corregir la usan; el id va codificado porque
// llega de la URL de la página y podría traer cualquier cosa.
export function urlPrestamo(id: number | string): string {
  return `/api/prestamos/${encodeURIComponent(String(id))}`;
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
