import { dosCifras, fechaCorta } from './formato.ts';
import { comprobante, hoyLocal } from './prestamos.ts';

// El rastro de los cambios sensibles (GET /api/auditoria, solo del administrador). Aquí vive lo que
// la pantalla necesita para contarlo con palabras: sin React, para probarlo con valores sueltos.

// Las acciones que la base deja guardar (servidor/src/auditoria/modelo.ts). `registroId` es el id
// del registro afectado, y la acción dice a qué tabla se refiere.
export const ACCIONES = [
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
export type AccionAuditoria = (typeof ACCIONES)[number];

// Un registro tal como lo devuelve el servidor. `datos` es lo que se guardó de ese registro y su
// forma depende de la acción; por eso se lee con cuidado (ver detalleDe).
export interface RegistroAuditoria {
  id: number;
  accion: AccionAuditoria;
  registroId: number;
  motivo: string | null;
  datos: Record<string, unknown>;
  creadoEn: string;
  usuario: { id: number; nombre: string };
}

export interface PaginaAuditoria {
  registros: RegistroAuditoria[];
  total: number;
  pagina: number;
  paginas: number;
}

// Lo que la persona eligió ver: una acción (o todas) y la página.
export type FiltroAccion = AccionAuditoria | 'todas';
export interface VistaAuditoria {
  accion: FiltroAccion;
  pagina: number;
}

const TEXTO_ACCION: Record<AccionAuditoria, string> = {
  eliminar_prestamo: 'Préstamo eliminado',
  corregir_fecha: 'Fecha corregida',
  baja_equipo: 'Equipo dado de baja',
  eliminar_equipo: 'Equipo eliminado',
  crear_cuenta: 'Cuenta creada',
  aprobar_solicitud: 'Solicitud aprobada',
  rechazar_solicitud: 'Solicitud rechazada',
  cambiar_rol: 'Rol cambiado',
  cambiar_estado_cuenta: 'Cuenta activada o desactivada',
  cambiar_revision: 'Revisión diaria reprogramada',
};

export function textoAccion(accion: AccionAuditoria): string {
  return TEXTO_ACCION[accion];
}

const esTexto = (valor: unknown): valor is string => typeof valor === 'string' && valor !== '';

// Sobre qué fue el cambio, en una línea. Los datos se guardaron al momento de la acción y su forma
// depende de ella; si falta algo o viene con otra forma, se dice solo de qué registro se trata, en
// vez de romper la pantalla.
export function detalleDe(
  registro: Pick<RegistroAuditoria, 'accion' | 'registroId' | 'datos'>,
): string {
  const { accion, registroId, datos } = registro;
  switch (accion) {
    case 'eliminar_prestamo': {
      const persona = datos.persona;
      return esTexto(persona) ? `${comprobante(registroId)} · ${persona}` : comprobante(registroId);
    }
    case 'corregir_fecha': {
      const cambio = datos.fecha_prevista;
      if (typeof cambio === 'object' && cambio !== null) {
        const { antes, despues } = cambio as Record<string, unknown>;
        if (esTexto(antes) && esTexto(despues)) {
          return `${comprobante(registroId)} · vence el ${fechaCorta(antes)} → ${fechaCorta(despues)}`;
        }
      }
      return comprobante(registroId);
    }
    case 'baja_equipo':
    case 'eliminar_equipo': {
      if (typeof datos.numero !== 'number') return `Equipo #${registroId}`;
      const nombre = `Equipo n.º ${dosCifras(datos.numero)}`;
      return esTexto(datos.numero_serie) ? `${nombre} · serie ${datos.numero_serie}` : nombre;
    }
    case 'crear_cuenta':
      return esTexto(datos.email) && esTexto(datos.rol)
        ? `${datos.email} (${datos.rol})`
        : `Cuenta #${registroId}`;
    case 'cambiar_rol': {
      const { antes, despues } = datos;
      return esTexto(antes) && esTexto(despues)
        ? `Cuenta #${registroId} · ${antes} → ${despues}`
        : `Cuenta #${registroId}`;
    }
    case 'cambiar_estado_cuenta':
      return typeof datos.activo === 'boolean'
        ? `Cuenta #${registroId} · ${datos.activo ? 'activada' : 'desactivada'}`
        : `Cuenta #${registroId}`;
    case 'aprobar_solicitud':
    case 'rechazar_solicitud':
      return `Solicitud #${registroId}`;
    case 'cambiar_revision':
      return 'Hora de la revisión diaria';
  }
}

// "2 dic 2026, 14:05": el día y la hora LOCALES de quien mira (la base guarda el instante en UTC).
export function fechaHora(iso: string): string {
  const momento = new Date(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${fechaCorta(hoyLocal(momento))}, ${dos(momento.getHours())}:${dos(momento.getMinutes())}`;
}

// La petición de una página. Lo que está por defecto (todas las acciones, página 1) no se manda.
export function urlAuditoria(vista: VistaAuditoria): string {
  const params = new URLSearchParams();
  if (vista.accion !== 'todas') params.set('accion', vista.accion);
  if (vista.pagina > 1) params.set('pagina', String(vista.pagina));
  const texto = params.toString();
  return texto === '' ? '/api/auditoria' : `/api/auditoria?${texto}`;
}
