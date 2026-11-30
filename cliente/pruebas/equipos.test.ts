import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { accionDe } from '../src/acciones.ts';
import { etiquetaDeTipo, resumen } from '../src/formato.ts';
import type { EstadoEquipo } from '../src/useEquipos.ts';

// Las reglas y los textos de las pantallas de equipos, con valores sueltos: sin React.
describe('accionDe', () => {
  test('prestado: ninguna acción (primero se devuelve)', () => {
    assert.equal(accionDe({ estado: 'prestado', tieneHistorial: true }), 'prestado');
  });

  test('con historial se da de baja; sin historial se elimina', () => {
    assert.equal(accionDe({ estado: 'disponible', tieneHistorial: true }), 'baja');
    assert.equal(accionDe({ estado: 'en_mantenimiento', tieneHistorial: true }), 'baja');
    assert.equal(accionDe({ estado: 'disponible', tieneHistorial: false }), 'eliminar');
  });

  test('de baja ya no admite cambios', () => {
    assert.equal(accionDe({ estado: 'de_baja', tieneHistorial: true }), 'ninguna');
  });
});

describe('etiquetaDeTipo', () => {
  test('muestra el tipo con mayúscula y su cantidad, sin adivinar plurales', () => {
    assert.equal(etiquetaDeTipo('laptop', 5), 'Laptop · 5');
    assert.equal(etiquetaDeTipo('router', 1), 'Router · 1');
  });
});

describe('resumen', () => {
  const equipos = (...estados: EstadoEquipo[]) => estados.map((estado) => ({ estado }));

  test('cuenta solo los estados que existen, en singular o plural', () => {
    assert.equal(resumen(equipos('disponible')), '1 equipo: 1 disponible.');
    assert.equal(
      resumen(equipos('disponible', 'disponible', 'prestado', 'de_baja')),
      '4 equipos: 2 disponibles, 1 prestado y 1 de baja.',
    );
  });

  test('sin equipos', () => {
    assert.equal(resumen([]), '0 equipos.');
  });
});
