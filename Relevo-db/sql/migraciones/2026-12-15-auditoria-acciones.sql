-- Amplía las acciones que acepta la auditoría (aprobar y rechazar solicitudes, cambios de cuentas
-- y de la revisión diaria). Para una base que YA existe: una base nueva ya trae esto desde
-- 01-esquema.sql. Se puede correr más de una vez.
--   docker compose exec -T db psql -U relevo -d relevo -f /sql/migraciones/2026-12-15-auditoria-acciones.sql

BEGIN;

SET LOCAL search_path TO relevo;

ALTER TABLE auditoria DROP CONSTRAINT IF EXISTS auditoria_accion_check;
ALTER TABLE auditoria ADD CONSTRAINT auditoria_accion_check
    CHECK (accion IN ('eliminar_prestamo', 'corregir_fecha', 'baja_equipo',
                      'eliminar_equipo', 'crear_cuenta', 'aprobar_solicitud',
                      'rechazar_solicitud', 'cambiar_rol', 'cambiar_estado_cuenta',
                      'cambiar_revision'));

COMMENT ON COLUMN auditoria.accion IS 'eliminar_prestamo, corregir_fecha, baja_equipo, eliminar_equipo, crear_cuenta, aprobar_solicitud, rechazar_solicitud, cambiar_rol, cambiar_estado_cuenta o cambiar_revision';

COMMIT;
