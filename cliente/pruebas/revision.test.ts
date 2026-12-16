import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  detalleDeEjecucion,
  duracionTexto,
  lineasDeEjecucion,
  problemaDeProgramacion,
  textoProximaRevision,
  titularDeEjecucion,
  urlEjecuciones,
} from '../src/revision.ts';
import type { Ejecucion } from '../src/revision.ts';

const ejecucion = (parcial: Partial<Ejecucion> = {}): Ejecucion => ({
  id: 1,
  iniciadoEn: new Date('2026-12-15T06:00:02').toISOString(),
  finalizadoEn: new Date('2026-12-15T06:00:03.400').toISOString(),
  estado: 'correcta',
  prestamosVencidos: 1,
  mantenimientosPendientes: 2,
  avisosCreados: 1,
  error: null,
  ...parcial,
});

describe('problemaDeProgramacion', () => {
  test('una hora y una zona válidas no tienen problema', () => {
    assert.equal(problemaDeProgramacion('06:00', 'America/Guatemala'), null);
    assert.equal(problemaDeProgramacion('23:59', 'UTC'), null);
  });

  test('avisa de una hora mal escrita', () => {
    for (const hora of ['', '6:00', '24:00', '06:60', '06:00:00', 'seis']) {
      assert.match(problemaDeProgramacion(hora, 'UTC') ?? '', /HH:MM/, hora);
    }
  });

  test('avisa de una zona que no es un nombre IANA, también los desfases', () => {
    for (const zona of ['', 'Marte/Fobos', '+05:00', 'Guatemala']) {
      assert.match(problemaDeProgramacion('06:00', zona) ?? '', /zona horaria/, zona);
    }
  });
});

describe('textoProximaRevision', () => {
  // Guatemala está en UTC−6, sin horario de verano: las 06:00 locales son las 12:00 UTC.
  const zona = 'America/Guatemala';

  test('si en la zona todavía no llegó la hora, es hoy', () => {
    // 2026-12-15 es martes; 05:00 en Guatemala.
    assert.equal(
      textoProximaRevision(new Date('2026-12-15T11:00:00Z'), '06:00', zona),
      'martes 15 dic, 06:00',
    );
  });

  test('si ya pasó, es mañana', () => {
    assert.equal(
      textoProximaRevision(new Date('2026-12-15T13:00:00Z'), '06:00', zona),
      'miércoles 16 dic, 06:00',
    );
  });

  test('cuenta el día de la ZONA, no el del navegador (a las 02:00 UTC aún es el día anterior)', () => {
    assert.equal(
      textoProximaRevision(new Date('2026-12-16T02:00:00Z'), '06:00', zona),
      'miércoles 16 dic, 06:00',
    );
  });

  test('cruza el fin de año', () => {
    assert.equal(
      textoProximaRevision(new Date('2026-12-31T23:00:00Z'), '06:00', zona),
      'viernes 1 ene, 06:00',
    );
  });
});

describe('detalleDeEjecucion', () => {
  test('sin novedades, con lo encontrado y con el error de una corrida fallida', () => {
    assert.equal(
      detalleDeEjecucion(ejecucion({ prestamosVencidos: 0, mantenimientosPendientes: 0 })),
      'Sin novedades',
    );
    assert.equal(
      detalleDeEjecucion(ejecucion({ prestamosVencidos: 1, mantenimientosPendientes: 2 })),
      '1 préstamo vencido · 2 mantenimientos pendientes',
    );
    assert.equal(
      detalleDeEjecucion(ejecucion({ prestamosVencidos: 3, mantenimientosPendientes: 0 })),
      '3 préstamos vencidos',
    );
    assert.equal(
      detalleDeEjecucion(ejecucion({ estado: 'fallida', error: 'La base no respondió' })),
      'La base no respondió',
    );
    assert.equal(detalleDeEjecucion(ejecucion({ estado: 'en_curso' })), 'En curso');
  });
});

describe('duracionTexto', () => {
  test('dice los segundos con coma, y null si aún no termina', () => {
    assert.equal(duracionTexto(ejecucion()), '1,4 s');
    assert.equal(duracionTexto(ejecucion({ finalizadoEn: null })), null);
  });
});

describe('lineasDeEjecucion', () => {
  test('una corrida correcta cuenta lo que encontró y su cierre', () => {
    const lineas = lineasDeEjecucion(ejecucion());
    assert.deepEqual(
      lineas.map((l) => [l.hora, l.texto]),
      [
        ['06:00:02', 'Revisión iniciada'],
        ['06:00:03', 'Préstamos vencidos: 1'],
        ['06:00:03', 'Mantenimientos pendientes: 2'],
        ['06:00:03', 'Avisos nuevos: 1'],
        ['06:00:03', 'Revisión terminada'],
      ],
    );
    assert.equal(lineas[1].tono, 'aviso');
  });

  test('una corrida fallida termina con su error; una en curso, con el inicio', () => {
    const fallida = lineasDeEjecucion(ejecucion({ estado: 'fallida', error: 'Se cayó' }));
    assert.equal(fallida.length, 2);
    assert.equal(fallida[1].texto, 'Se cayó');
    assert.equal(fallida[1].tono, 'error');
    assert.equal(
      lineasDeEjecucion(ejecucion({ estado: 'en_curso', finalizadoEn: null })).length,
      1,
    );
  });
});

describe('titularDeEjecucion y urlEjecuciones', () => {
  test('«de hoy» o la fecha de la última corrida', () => {
    assert.equal(
      titularDeEjecucion(ejecucion(), new Date('2026-12-15T18:00:00')),
      'Ejecución de hoy',
    );
    assert.equal(
      titularDeEjecucion(ejecucion(), new Date('2026-12-17T10:00:00')),
      'Última ejecución, 15 dic',
    );
  });

  test('la primera página no manda parámetro', () => {
    assert.equal(urlEjecuciones(1), '/api/revision/ejecuciones');
    assert.equal(urlEjecuciones(3), '/api/revision/ejecuciones?pagina=3');
  });
});
