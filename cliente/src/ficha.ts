import { fechaCorta } from './formato.ts';
import { diasEntre, estadoDe } from './prestamos.ts';
import type { Prestamo } from './prestamos.ts';
import type { Equipo } from './useEquipos.ts';

// La ficha de un equipo (boceto 15): quién lo tiene, cuándo toca mantenimiento y quién lo ha
// tenido. Lo que sigue arma esos textos a partir de los datos del servidor: sin React, para
// probarlo con valores sueltos. `hoy` es la fecha local («AAAA-MM-DD», ver hoyLocal).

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

// «2026-11-13» → «13 de noviembre».
export function fechaLarga(fecha: string): string {
  const [, mes, dia] = fecha.split('-');
  return `${Number(dia)} de ${MESES_LARGOS[Number(mes) - 1]}`;
}

// «Ana Pérez» → «AP»; con un solo nombre, su inicial; vacío, «?».
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return '?';
  const letras =
    palabras.length === 1 ? [palabras[0]] : [palabras[0], palabras[palabras.length - 1]];
  return letras.map((palabra) => palabra[0].toUpperCase()).join('');
}

// El préstamo abierto del equipo (a lo sumo uno), o null.
export function prestamoActual(prestamos: Pick<Prestamo, 'fechaDevolucion'>[]): number | null {
  const posicion = prestamos.findIndex((prestamo) => prestamo.fechaDevolucion === null);
  return posicion === -1 ? null : posicion;
}

// «Ana Pérez lo devuelve el 13 de noviembre. Quedan 7 días.», o si ya se pasó, «…Lleva 3 días tarde.»
export function textoPrestamoActual(
  prestamo: Pick<Prestamo, 'persona' | 'fechaPrevista' | 'fechaDevolucion'>,
  hoy: string,
): string {
  const estado = estadoDe(prestamo, hoy);
  const base = `${prestamo.persona} lo devuelve el ${fechaLarga(prestamo.fechaPrevista)}.`;
  switch (estado.tipo) {
    case 'quedan':
      return `${base} ${estado.dias === 1 ? 'Queda 1 día' : `Quedan ${estado.dias} días`}.`;
    case 'hoy':
      return `${base} Vence hoy.`;
    case 'tarde':
      return `${base} Lleva ${estado.dias} ${estado.dias === 1 ? 'día' : 'días'} tarde.`;
    case 'devuelto':
      return `${prestamo.persona} ya lo devolvió.`;
  }
}

// El segundo sello de la cabecera: «Mantenimiento al día», «pendiente» o sin programar.
export function estadoMantenimiento(
  equipo: Pick<Equipo, 'estado' | 'proximoMantenimiento'>,
  hoy: string,
): { texto: string; alDia: boolean } {
  if (equipo.estado === 'de_baja') return { texto: 'De baja', alDia: false };
  if (equipo.proximoMantenimiento === null) {
    return { texto: 'Sin mantenimiento programado', alDia: false };
  }
  return diasEntre(hoy, equipo.proximoMantenimiento) < 0 || equipo.proximoMantenimiento === hoy
    ? { texto: 'Mantenimiento pendiente', alDia: false }
    : { texto: 'Mantenimiento al día', alDia: true };
}

// Cuántos días faltan para el próximo mantenimiento, dicho con palabras; null si no hay fecha.
export function textoFaltaMantenimiento(proximo: string | null, hoy: string): string | null {
  if (proximo === null) return null;
  const dias = diasEntre(hoy, proximo);
  if (dias === 0) return 'Toca hoy.';
  if (dias < 0) return `Venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}.`;
  return `Faltan ${dias} ${dias === 1 ? 'día' : 'días'}.`;
}

export interface PasoDeLinea {
  id: number;
  persona: string;
  iniciales: string;
  // «2 nov → hoy», «5 → 28 oct» o «12 sep → 30 sep»
  rango: string;
  // «Lo tiene ahora», «Vencido» o «Devuelto».
  estado: string;
}

// «5 → 28 oct» cuando salió y volvió el mismo mes; si no, las dos fechas completas.
function rangoDe(salida: string, fin: string | null): string {
  if (fin === null) return `${fechaCorta(salida, false)} → hoy`;
  if (salida.slice(0, 7) === fin.slice(0, 7)) {
    return `${Number(salida.slice(8))} → ${fechaCorta(fin, false)}`;
  }
  return `${fechaCorta(salida, false)} → ${fechaCorta(fin, false)}`;
}

// «Quién lo ha tenido», en el orden que manda el servidor (el más reciente primero).
export function lineaDeTiempo(
  prestamos: Pick<
    Prestamo,
    'id' | 'persona' | 'fechaSalida' | 'fechaPrevista' | 'fechaDevolucion'
  >[],
  hoy: string,
): PasoDeLinea[] {
  return prestamos.map((prestamo) => {
    const estado = estadoDe(prestamo, hoy);
    return {
      id: prestamo.id,
      persona: prestamo.persona,
      iniciales: iniciales(prestamo.persona),
      rango: rangoDe(prestamo.fechaSalida, prestamo.fechaDevolucion),
      estado:
        estado.tipo === 'devuelto'
          ? 'Devuelto'
          : estado.tipo === 'tarde'
            ? 'Vencido'
            : 'Lo tiene ahora',
    };
  });
}
