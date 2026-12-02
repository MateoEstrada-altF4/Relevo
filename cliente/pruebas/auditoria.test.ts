import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { detalleDe, fechaHora, textoAccion, urlAuditoria } from '../src/auditoria.ts';
import type { AccionAuditoria } from '../src/auditoria.ts';

// Cómo se cuenta cada registro de la auditoría en pantalla: con valores sueltos, sin React.
const registro = (accion: AccionAuditoria, registroId: number, datos: Record<string, unknown>) => ({
  accion,
  registroId,
  datos,
});

describe('textoAccion', () => {
  test('cada acción tiene su texto', () => {
    assert.equal(textoAccion('eliminar_prestamo'), 'Préstamo eliminado');
    assert.equal(textoAccion('corregir_fecha'), 'Fecha corregida');
    assert.equal(textoAccion('baja_equipo'), 'Equipo dado de baja');
    assert.equal(textoAccion('eliminar_equipo'), 'Equipo eliminado');
    assert.equal(textoAccion('crear_cuenta'), 'Cuenta creada');
  });
});

describe('detalleDe', () => {
  test('un préstamo eliminado dice el comprobante y la persona', () => {
    assert.equal(
      detalleDe(registro('eliminar_prestamo', 12, { persona: 'Ana Pérez', equipo_id: 3 })),
      'PR-0012 · Ana Pérez',
    );
  });

  test('una fecha corregida dice de qué fecha a qué fecha', () => {
    assert.equal(
      detalleDe(
        registro('corregir_fecha', 7, {
          fecha_prevista: { antes: '2026-12-05', despues: '2026-12-09' },
        }),
      ),
      'PR-0007 · vence el 5 dic 2026 → 9 dic 2026',
    );
  });

  test('un equipo dado de baja o eliminado dice su número de inventario y su serie', () => {
    assert.equal(
      detalleDe(registro('baja_equipo', 4, { numero: 7, numero_serie: 'SN-123' })),
      'Equipo n.º 07 · serie SN-123',
    );
    assert.equal(
      detalleDe(registro('eliminar_equipo', 4, { numero: 12, numero_serie: null })),
      'Equipo n.º 12',
    );
  });

  test('una cuenta creada dice el correo y el rol', () => {
    assert.equal(
      detalleDe(registro('crear_cuenta', 9, { email: 'ana@relevo.test', rol: 'encargado' })),
      'ana@relevo.test (encargado)',
    );
  });

  test('con datos que no tienen la forma esperada, no se rompe y dice solo el registro', () => {
    assert.equal(detalleDe(registro('eliminar_prestamo', 12, {})), 'PR-0012');
    assert.equal(detalleDe(registro('corregir_fecha', 7, { fecha_prevista: 'raro' })), 'PR-0007');
    assert.equal(detalleDe(registro('baja_equipo', 4, { numero: 'x' })), 'Equipo #4');
    assert.equal(detalleDe(registro('crear_cuenta', 9, {})), 'Cuenta #9');
  });
});

describe('fechaHora', () => {
  test('dice el día y la hora LOCALES, con la hora de dos cifras', () => {
    const iso = new Date(2026, 11, 2, 14, 5).toISOString();
    assert.equal(fechaHora(iso), '2 dic 2026, 14:05');
    assert.equal(fechaHora(new Date(2026, 0, 9, 9, 0).toISOString()), '9 ene 2026, 09:00');
  });
});

describe('urlAuditoria', () => {
  test('sin filtro y en la primera página no manda nada', () => {
    assert.equal(urlAuditoria({ accion: 'todas', pagina: 1 }), '/api/auditoria');
  });

  test('manda la acción y la página cuando no son las de por defecto', () => {
    assert.equal(
      urlAuditoria({ accion: 'baja_equipo', pagina: 3 }),
      '/api/auditoria?accion=baja_equipo&pagina=3',
    );
    assert.equal(urlAuditoria({ accion: 'todas', pagina: 2 }), '/api/auditoria?pagina=2');
  });
});
