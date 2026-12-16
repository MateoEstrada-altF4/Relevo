import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  estadoMantenimiento,
  fechaLarga,
  iniciales,
  lineaDeTiempo,
  prestamoActual,
  textoFaltaMantenimiento,
  textoPrestamoActual,
} from '../src/ficha.ts';

const hoy = '2026-11-06';

describe('iniciales y fechaLarga', () => {
  test('primera y última palabra del nombre', () => {
    assert.equal(iniciales('Ana Pérez'), 'AP');
    assert.equal(iniciales('  marta  del carmen solís '), 'MS');
    assert.equal(iniciales('Cher'), 'C');
    assert.equal(iniciales('   '), '?');
  });

  test('«13 de noviembre»', () => {
    assert.equal(fechaLarga('2026-11-13'), '13 de noviembre');
    assert.equal(fechaLarga('2026-01-05'), '5 de enero');
  });
});

describe('textoPrestamoActual', () => {
  const prestamo = (fechaPrevista: string, fechaDevolucion: string | null = null) => ({
    persona: 'Ana Pérez',
    fechaPrevista,
    fechaDevolucion,
  });

  test('con tiempo, hoy y tarde', () => {
    assert.equal(
      textoPrestamoActual(prestamo('2026-11-13'), hoy),
      'Ana Pérez lo devuelve el 13 de noviembre. Quedan 7 días.',
    );
    assert.match(textoPrestamoActual(prestamo('2026-11-07'), hoy), /Queda 1 día\.$/);
    assert.match(textoPrestamoActual(prestamo('2026-11-06'), hoy), /Vence hoy\.$/);
    assert.match(textoPrestamoActual(prestamo('2026-11-03'), hoy), /Lleva 3 días tarde\.$/);
    assert.match(textoPrestamoActual(prestamo('2026-11-05'), hoy), /Lleva 1 día tarde\.$/);
  });
});

describe('estadoMantenimiento y textoFaltaMantenimiento', () => {
  test('al día, pendiente, sin programar y de baja', () => {
    const eq = (estado: 'disponible' | 'de_baja', proximo: string | null) => ({
      estado,
      proximoMantenimiento: proximo,
    });
    assert.deepEqual(estadoMantenimiento(eq('disponible', '2026-11-15'), hoy), {
      texto: 'Mantenimiento al día',
      alDia: true,
    });
    assert.equal(
      estadoMantenimiento(eq('disponible', '2026-11-06'), hoy).texto,
      'Mantenimiento pendiente',
    );
    assert.equal(estadoMantenimiento(eq('disponible', '2026-10-01'), hoy).alDia, false);
    assert.equal(
      estadoMantenimiento(eq('disponible', null), hoy).texto,
      'Sin mantenimiento programado',
    );
    assert.equal(estadoMantenimiento(eq('de_baja', '2026-12-01'), hoy).texto, 'De baja');
  });

  test('cuánto falta', () => {
    assert.equal(textoFaltaMantenimiento(null, hoy), null);
    assert.equal(textoFaltaMantenimiento('2026-11-15', hoy), 'Faltan 9 días.');
    assert.equal(textoFaltaMantenimiento('2026-11-07', hoy), 'Faltan 1 día.');
    assert.equal(textoFaltaMantenimiento('2026-11-06', hoy), 'Toca hoy.');
    assert.equal(textoFaltaMantenimiento('2026-11-04', hoy), 'Venció hace 2 días.');
  });
});

describe('prestamoActual y lineaDeTiempo', () => {
  const prestamos = [
    {
      id: 4,
      persona: 'Ana Pérez',
      fechaSalida: '2026-11-02',
      fechaPrevista: '2026-11-13',
      fechaDevolucion: null,
    },
    {
      id: 3,
      persona: 'Diego Ruiz',
      fechaSalida: '2026-10-05',
      fechaPrevista: '2026-10-28',
      fechaDevolucion: '2026-10-28',
    },
    {
      id: 2,
      persona: 'Marta Solís',
      fechaSalida: '2026-09-12',
      fechaPrevista: '2026-09-30',
      fechaDevolucion: '2026-10-02',
    },
  ];

  test('el préstamo abierto, si lo hay', () => {
    assert.equal(prestamoActual(prestamos), 0);
    assert.equal(prestamoActual(prestamos.slice(1)), null);
    assert.equal(prestamoActual([]), null);
  });

  test('cada paso lleva iniciales, rango y estado, en el orden recibido', () => {
    assert.deepEqual(
      lineaDeTiempo(prestamos, hoy).map((p) => [p.iniciales, p.rango, p.estado]),
      [
        ['AP', '2 nov → hoy', 'Lo tiene ahora'],
        ['DR', '5 → 28 oct', 'Devuelto'],
        ['MS', '12 sep → 2 oct', 'Devuelto'],
      ],
    );
  });

  test('un préstamo abierto y pasado de fecha dice «Vencido»', () => {
    const [paso] = lineaDeTiempo([{ ...prestamos[0], fechaPrevista: '2026-11-01' }], hoy);
    assert.equal(paso.estado, 'Vencido');
  });
});
