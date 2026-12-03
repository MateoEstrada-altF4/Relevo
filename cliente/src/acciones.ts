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

// Qué se ofrece para el MANTENIMIENTO de un equipo (lo pueden hacer el encargado y el
// administrador). "enviar" lo manda a servicio (deja de poder prestarse); "registrar" anota un
// mantenimiento ya hecho y lo deja disponible. Uno disponible admite las dos (registrar es un
// mantenimiento preventivo); uno en mantenimiento, solo registrar; uno prestado no admite ninguna
// (primero se devuelve) ni uno de baja. Misma regla que el servidor, para no ofrecer lo que
// rechazaría; quien decide sigue siendo el servidor.
export type AccionMantenimiento = 'enviar' | 'registrar';

export function mantenimientoDe(equipo: Pick<Equipo, 'estado'>): AccionMantenimiento[] {
  if (equipo.estado === 'disponible') return ['enviar', 'registrar'];
  if (equipo.estado === 'en_mantenimiento') return ['registrar'];
  return [];
}
