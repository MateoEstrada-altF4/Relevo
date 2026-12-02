// Lo que define a un préstamo y cabe en sus columnas (ver el esquema), y el manejo de sus
// fechas. Lo usan la validación, la capa de datos y las rutas.

export const LARGO_MAX_NOMBRE = 100;
export const LARGO_MAX_NOTA = 500;
// Cuántos días atrás puede ser la salida: permite anotar tarde un préstamo que ya ocurrió.
export const DIAS_ATRAS_SALIDA = 7;
// Cuántos préstamos trae cada página de la lista.
export const TAMANO_PAGINA = 20;
// Los filtros de la lista. "Activo" es el abierto que aún no pasó su fecha prevista (incluye el
// que vence hoy); "vencido", el abierto cuya fecha prevista ya pasó; "devuelto", el que tiene
// fecha de devolución.
export const ESTADOS_LISTA = ['todos', 'activos', 'vencidos', 'devueltos'] as const;
export type EstadoLista = (typeof ESTADOS_LISTA)[number];

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Suma (o resta) días a una fecha "AAAA-MM-DD". Se calcula en UTC: una fecha de día no tiene
// zona, y en UTC no hay cambios de horario que puedan saltarse o repetir un día.
export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

// "2026-12-03" → "3 dic 2026", para los mensajes que lee la persona.
export function fechaLegible(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return `${Number(dia)} ${MESES[Number(mes) - 1]} ${anio}`;
}
