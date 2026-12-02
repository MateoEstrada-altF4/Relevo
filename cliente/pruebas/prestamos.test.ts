import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  coincide,
  comprobante,
  diasEntre,
  estadoDe,
  fechasIniciales,
  haceCuanto,
  leerConflicto,
  hoyLocal,
  listaVieja,
  sumarDias,
  textoEstado,
  urlPrestamo,
  ventanaSalida,
} from '../src/prestamos.ts';
import type { Prestamo } from '../src/prestamos.ts';

// Fechas y estado de un préstamo, con fechas fijas: sin React ni servidor.
const HOY = '2026-12-10';

function prestamo(cambios: Partial<Prestamo> = {}): Prestamo {
  return {
    id: 148,
    equipo: { id: 9, tipo: 'laptop', numero: 9 },
    persona: 'Ana Pérez',
    fechaSalida: '2026-12-06',
    fechaPrevista: '2026-12-13',
    fechaDevolucion: null,
    nota: null,
    registradoPor: 'Carlos Méndez',
    creadoEn: '2026-12-06T15:00:00.000Z',
    ...cambios,
  };
}

describe('fechas', () => {
  test('hoyLocal usa la fecha local, no la UTC', () => {
    // Las 23:30 locales del 1 de diciembre siguen siendo el 1, aunque en UTC ya sea el 2.
    assert.equal(hoyLocal(new Date(2026, 11, 1, 23, 30)), '2026-12-01');
    assert.equal(hoyLocal(new Date(2026, 0, 5, 0, 5)), '2026-01-05');
  });

  test('sumarDias y diasEntre cruzan meses y años', () => {
    assert.equal(sumarDias('2026-12-28', 7), '2027-01-04');
    assert.equal(sumarDias('2026-03-01', -1), '2026-02-28');
    assert.equal(diasEntre('2026-12-30', '2027-01-02'), 3);
    assert.equal(diasEntre('2026-12-10', '2026-12-07'), -3);
  });
});

describe('estado de un préstamo', () => {
  test('abierto: quedan días, vence hoy o va tarde', () => {
    assert.deepEqual(estadoDe(prestamo({ fechaPrevista: '2026-12-14' }), HOY), {
      tipo: 'quedan',
      dias: 4,
    });
    assert.deepEqual(estadoDe(prestamo({ fechaPrevista: HOY }), HOY), { tipo: 'hoy' });
    assert.deepEqual(estadoDe(prestamo({ fechaPrevista: '2026-12-03' }), HOY), {
      tipo: 'tarde',
      dias: 7,
    });
  });

  test('devuelto, aunque la fecha prevista ya pasó', () => {
    assert.deepEqual(
      estadoDe(prestamo({ fechaPrevista: '2026-12-01', fechaDevolucion: '2026-12-02' }), HOY),
      { tipo: 'devuelto' },
    );
  });

  test('el texto concuerda en singular y plural', () => {
    assert.equal(textoEstado({ tipo: 'tarde', dias: 1 }), '1 día tarde');
    assert.equal(textoEstado({ tipo: 'tarde', dias: 3 }), '3 días tarde');
    assert.equal(textoEstado({ tipo: 'hoy' }), 'Vence hoy');
    assert.equal(textoEstado({ tipo: 'quedan', dias: 1 }), 'Queda 1 día');
    assert.equal(textoEstado({ tipo: 'quedan', dias: 4 }), 'Quedan 4 días');
    assert.equal(textoEstado({ tipo: 'devuelto' }), 'Devuelto');
  });
});

describe('búsqueda y comprobante', () => {
  test('busca por equipo o por persona, sin mayúsculas ni acentos', () => {
    const p = prestamo();
    assert.ok(coincide(p, 'laptop 09'));
    assert.ok(coincide(p, 'ANA PEREZ'));
    assert.ok(coincide(p, '  '));
    assert.ok(!coincide(p, 'monitor'));
  });

  test('el comprobante tiene cuatro cifras, o puntos mientras no hay número', () => {
    assert.equal(comprobante(148), 'PR-0148');
    assert.equal(comprobante(12345), 'PR-12345');
    assert.equal(comprobante(null), 'PR-····');
  });

  test('la dirección de un préstamo codifica el id, venga como número o como texto', () => {
    assert.equal(urlPrestamo(12), '/api/prestamos/12');
    assert.equal(urlPrestamo('12'), '/api/prestamos/12');
    assert.equal(urlPrestamo('a/b?c'), '/api/prestamos/a%2Fb%3Fc');
  });
});

describe('formulario de registro', () => {
  test('la salida puede ser de hoy o de los 7 días anteriores', () => {
    assert.deepEqual(ventanaSalida('2026-12-03'), { min: '2026-11-26', max: '2026-12-03' });
  });

  test('por defecto sale hoy y vuelve en una semana', () => {
    assert.deepEqual(fechasIniciales('2026-12-28'), {
      salida: '2026-12-28',
      prevista: '2027-01-04',
    });
  });
});

describe('conflicto al registrar', () => {
  const conflicto = {
    prestamoId: 7,
    persona: 'Diego Ruiz',
    registradoPor: 'Paula Herrera',
    creadoEn: '2026-12-01T15:00:00.000Z',
  };

  test('leerConflicto acepta el conflicto del servidor y rechaza lo demás', () => {
    assert.deepEqual(leerConflicto({ error: 'x', conflicto }), conflicto);
    for (const cuerpo of [
      undefined,
      null,
      'texto',
      { error: 'x' },
      { conflicto: { ...conflicto, prestamoId: '7' } },
      { conflicto: { ...conflicto, persona: undefined } },
    ]) {
      assert.equal(leerConflicto(cuerpo), null, JSON.stringify(cuerpo));
    }
  });

  test('haceCuanto: segundos, minutos, y fecha con hora más allá de una hora', () => {
    const desde = '2026-12-01T15:00:00.000Z';
    const en = (ms: number) => new Date(Date.parse(desde) + ms);
    assert.equal(haceCuanto(desde, en(12_000)), 'hace unos segundos');
    // Reloj del cliente atrasado respecto al servidor: nunca "hace -1 minutos".
    assert.equal(haceCuanto(desde, en(-30_000)), 'hace unos segundos');
    assert.equal(haceCuanto(desde, en(60_000)), 'hace 1 minuto');
    assert.equal(haceCuanto(desde, en(59 * 60_000)), 'hace 59 minutos');
    assert.match(haceCuanto(desde, en(2 * 3_600_000)), /^el \d{1,2} dic 2026 a las \d{2}:\d{2}$/);
  });

  test('listaVieja: solo un 409 o un equipo que ya no existe piden recargar la lista', () => {
    const noExiste = { error: 'El equipo no existe', codigo: 'EQUIPO_NO_EXISTE' };
    assert.equal(listaVieja(409, { error: 'El equipo ya no está disponible' }), true);
    assert.equal(listaVieja(400, noExiste), true);
    // Se decide por el código: con otro mensaje sigue valiendo, y el texto solo no basta.
    assert.equal(listaVieja(400, { ...noExiste, error: 'Ese equipo ya no está' }), true);
    assert.equal(listaVieja(400, { error: 'El equipo no existe' }), false);
    assert.equal(
      listaVieja(400, { error: 'La fecha prevista debe ser posterior a la salida' }),
      false,
    );
    assert.equal(listaVieja(0, undefined), false);
    assert.equal(listaVieja(500, { error: 'No se pudo completar la operación' }), false);
    assert.equal(listaVieja(400, 'texto'), false);
    assert.equal(listaVieja(400, null), false);
  });
});
