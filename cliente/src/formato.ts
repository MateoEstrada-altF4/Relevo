import type { EstadoEquipo } from './useEquipos.ts';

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

export const NOMBRE_ESTADO: Record<EstadoEquipo, string> = {
  disponible: 'Disponible',
  prestado: 'Prestado',
  en_mantenimiento: 'En mantenimiento',
  de_baja: 'De baja',
};
