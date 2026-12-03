import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { accionDe, mantenimientoDe } from '../src/acciones.ts';
import { etiquetaDeTipo, resumen, textoMantenimiento } from '../src/formato.ts';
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

// Qué se ofrece para el mantenimiento de un equipo: la misma regla del servidor, en palabras.
describe('mantenimientoDe', () => {
  test('disponible: se puede enviar a mantenimiento y también registrar uno (preventivo)', () => {
    assert.deepEqual(mantenimientoDe({ estado: 'disponible' }), ['enviar', 'registrar']);
  });

  test('en mantenimiento: solo registrar el que se hizo', () => {
    assert.deepEqual(mantenimientoDe({ estado: 'en_mantenimiento' }), ['registrar']);
  });

  test('prestado o de baja: nada (primero se devuelve; de baja ya no admite cambios)', () => {
    assert.deepEqual(mantenimientoDe({ estado: 'prestado' }), []);
    assert.deepEqual(mantenimientoDe({ estado: 'de_baja' }), []);
  });
});

describe('textoMantenimiento', () => {
  test('con último y próximo, dice los dos', () => {
    assert.equal(textoMantenimiento('2026-01-10', '2026-07-05'), 'últ. 10 ene · próx. 5 jul');
  });

  test('si las dos fechas son de años distintos, dice el año (si no, "2 dic · 2 dic" confunde)', () => {
    assert.equal(
      textoMantenimiento('2026-12-02', '2027-12-02'),
      'últ. 2 dic 2026 · próx. 2 dic 2027',
    );
  });

  test('solo con próximo, o solo con último', () => {
    assert.equal(textoMantenimiento(null, '2026-07-05'), 'próx. 5 jul');
    assert.equal(textoMantenimiento('2026-01-10', null), 'últ. 10 ene · sin próximo');
  });

  test('sin ninguno', () => {
    assert.equal(textoMantenimiento(null, null), 'sin mantenimiento programado');
  });
});
