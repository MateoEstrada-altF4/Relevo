import type { Equipo } from './useEquipos.ts';

// Qué acción, además de editar, se ofrece en la fila de un equipo. Es la misma regla del
// servidor, escrita en palabras: prestado, ninguna (primero se devuelve); con historial, darlo
// de baja; sin historial, eliminarlo. Un equipo de baja ya no admite cambios. La pantalla solo
// la usa para no ofrecer lo que el servidor rechazaría; quien decide sigue siendo el servidor.
export type AccionEquipo = 'ninguna' | 'prestado' | 'baja' | 'eliminar';

export function accionDe(equipo: Pick<Equipo, 'estado' | 'tieneHistorial'>): AccionEquipo {
  if (equipo.estado === 'de_baja') return 'ninguna';
  if (equipo.estado === 'prestado') return 'prestado';
  return equipo.tieneHistorial ? 'baja' : 'eliminar';
}
