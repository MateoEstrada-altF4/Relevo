// Lo que define a la auditoría y lo que cabe en sus columnas (ver el esquema, tabla `auditoria`).

// Las acciones que la base deja guardar (el CHECK de `auditoria.accion`). Si el esquema suma una,
// se suma aquí, y el filtro de la lista la acepta.
export const ACCIONES_AUDITORIA = [
  'eliminar_prestamo',
  'corregir_fecha',
  'baja_equipo',
  'eliminar_equipo',
  'crear_cuenta',
  'aprobar_solicitud',
  'rechazar_solicitud',
  'cambiar_rol',
  'cambiar_estado_cuenta',
  'cambiar_revision',
] as const;
export type AccionAuditoria = (typeof ACCIONES_AUDITORIA)[number];

// Cuántos registros trae cada página de la lista.
export const TAMANO_PAGINA = 20;
