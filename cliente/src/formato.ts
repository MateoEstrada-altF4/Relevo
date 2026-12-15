import type { Equipo, EstadoEquipo } from './useEquipos.ts';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// "2026-11-15" → "15 nov 2026" (o "15 nov" sin el año). Se corta el texto en vez de crear un
// Date: así la zona horaria del navegador no puede correr la fecha un día.
export function fechaCorta(fecha: string | null, conAnio = true): string {
  if (!fecha) return '—';
  const [anio, mes, dia] = fecha.split('-');
  const texto = `${Number(dia)} ${MESES[Number(mes) - 1]}`;
  return conAnio ? `${texto} ${anio}` : texto;
}

// El número de inventario se muestra con dos cifras, como la etiqueta del equipo: 7 → "07".
export function dosCifras(numero: number | null): string {
  return numero === null ? '00' : String(numero).padStart(2, '0');
}

export function mayusculaInicial(texto: string): string {
  return texto ? `${texto[0].toUpperCase()}${texto.slice(1)}` : texto;
}

export function nombreDe(equipo: { tipo: string; numero: number }): string {
  return `${mayusculaInicial(equipo.tipo)} ${dosCifras(equipo.numero)}`;
}

// Filtro por tipo con su cantidad: "Laptop · 5". Sin plural a propósito: los tipos vienen de la
// base, y una regla que adivina el plural en español fallaría con los que se agreguen
// (un "router" no es un "routeres").
export function etiquetaDeTipo(tipo: string, cantidad: number): string {
  return `${mayusculaInicial(tipo)} · ${cantidad}`;
}

// "12 equipos: 5 disponibles, 6 prestados y 1 de baja." (solo los estados que existen).
export function resumen(equipos: Pick<Equipo, 'estado'>[]): string {
  const cuenta = (estado: EstadoEquipo) => equipos.filter((e) => e.estado === estado).length;
  const partes = [
    [cuenta('disponible'), (n: number) => `${n} ${n === 1 ? 'disponible' : 'disponibles'}`],
    [cuenta('prestado'), (n: number) => `${n} ${n === 1 ? 'prestado' : 'prestados'}`],
    [cuenta('en_mantenimiento'), (n: number) => `${n} en mantenimiento`],
    [cuenta('de_baja'), (n: number) => `${n} de baja`],
  ] as const;
  const textos = partes.filter(([n]) => n > 0).map(([n, texto]) => texto(n));
  const total = `${equipos.length} ${equipos.length === 1 ? 'equipo' : 'equipos'}`;
  if (textos.length === 0) return `${total}.`;
  const ultimo = textos.pop() as string;
  return `${total}: ${textos.length > 0 ? `${textos.join(', ')} y ` : ''}${ultimo}.`;
}

export const NOMBRE_ESTADO: Record<EstadoEquipo, string> = {
  disponible: 'Disponible',
  prestado: 'Prestado',
  en_mantenimiento: 'En mantenimiento',
  de_baja: 'De baja',
};

// Lo que se dice del mantenimiento de un equipo: "últ. 10 ene · próx. 5 jul". Sin ninguna fecha,
// "sin mantenimiento programado". Sin el año, como la etiqueta del equipo, salvo que las dos
// fechas sean de años distintos: "últ. 2 dic · próx. 2 dic" parecería la misma fecha.
export function textoMantenimiento(ultimo: string | null, proximo: string | null): string {
  if (ultimo && proximo) {
    const conAnio = ultimo.slice(0, 4) !== proximo.slice(0, 4);
    return `últ. ${fechaCorta(ultimo, conAnio)} · próx. ${fechaCorta(proximo, conAnio)}`;
  }
  if (proximo) return `próx. ${fechaCorta(proximo, false)}`;
  if (ultimo) return `últ. ${fechaCorta(ultimo, false)} · sin próximo`;
  return 'sin mantenimiento programado';
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_LARGOS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

// "2026-11-13" → "viernes 13 de noviembre" (o "13 de noviembre" sin el día de la semana). El día de
// la semana se calcula en UTC sobre la fecha de día: con la hora local, un navegador al oeste de
// Greenwich diría "jueves".
export function fechaLarga(fecha: string, conDiaDeSemana = true): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const texto = `${dia} de ${MESES_LARGOS[mes - 1]}`;
  if (!conDiaDeSemana) return texto;
  return `${DIAS_SEMANA[new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay()]} ${texto}`;
}
