import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fechaLegible, sumarDias } from '../../src/prestamos/modelo.ts';
import {
  leerIdPrestamo,
  MENSAJE_ORDEN_FECHAS,
  MENSAJE_VENTANA_SALIDA,
  validarCorreccion,
  validarPrestamoNuevo,
} from '../../src/prestamos/validacion.ts';
import type { Lectura } from '../../src/validacion.ts';

// Validación de préstamos con valores sueltos: sin servidor ni base. "Hoy" se pasa como
// argumento, así las pruebas no dependen del día en que se corren.
const HOY = '2026-12-10';

function error<T>(lectura: Lectura<T>): string {
  assert.ok('error' in lectura, 'se esperaba un error');
  return lectura.error;
}

function prestamo(cambios: Record<string, unknown> = {}) {
  return {
    equipoId: 4,
    persona: 'Ana Pérez',
    fechaSalida: '2026-12-10',
    fechaPrevista: '2026-12-17',
    ...cambios,
  };
}

describe('validarPrestamoNuevo', () => {
  test('acepta un préstamo y normaliza el nombre sin cambiar sus mayúsculas', () => {
    assert.deepEqual(
      validarPrestamoNuevo(prestamo({ persona: '  ana   PÉREZ ', nota: '  ' }), HOY),
      {
        datos: {
          equipoId: 4,
          persona: 'ana PÉREZ',
          fechaSalida: '2026-12-10',
          fechaPrevista: '2026-12-17',
          nota: null,
        },
      },
    );
  });

  test('sin nota, la nota es null; con texto, se recorta', () => {
    const sinNota = validarPrestamoNuevo(prestamo(), HOY);
    assert.ok('datos' in sinNota);
    assert.equal(sinNota.datos.nota, null);
    const conNota = validarPrestamoNuevo(prestamo({ nota: '  con cargador ' }), HOY);
    assert.ok('datos' in conNota);
    assert.equal(conNota.datos.nota, 'con cargador');
  });

  test('la salida acepta un día de margen a cada lado de la ventana local', () => {
    // hoy − 8 y hoy + 1 en UTC cubren "hoy − 7" y "hoy" en cualquier zona horaria.
    for (const fechaSalida of ['2026-12-02', '2026-12-11']) {
      const lectura = validarPrestamoNuevo(
        prestamo({ fechaSalida, fechaPrevista: '2026-12-20' }),
        HOY,
      );
      assert.ok('datos' in lectura, fechaSalida);
    }
    for (const fechaSalida of ['2026-12-01', '2026-12-12']) {
      assert.equal(
        error(validarPrestamoNuevo(prestamo({ fechaSalida, fechaPrevista: '2026-12-20' }), HOY)),
        MENSAJE_VENTANA_SALIDA,
        fechaSalida,
      );
    }
  });

  test('la fecha prevista tiene que ser posterior a la salida', () => {
    assert.equal(
      error(validarPrestamoNuevo(prestamo({ fechaPrevista: '2026-12-10' }), HOY)),
      MENSAJE_ORDEN_FECHAS,
    );
  });

  test('rechaza una fecha que no existe', () => {
    assert.ok('error' in validarPrestamoNuevo(prestamo({ fechaPrevista: '2026-02-30' }), HOY));
  });

  test('el equipo debe ser un id posible', () => {
    for (const equipoId of [0, '3', 2147483648, 1.5, undefined]) {
      assert.equal(error(validarPrestamoNuevo(prestamo({ equipoId }), HOY)), 'Elige un equipo');
    }
  });

  test('quién recibe es obligatorio y tiene un largo máximo', () => {
    assert.equal(
      error(validarPrestamoNuevo(prestamo({ persona: '   ' }), HOY)),
      'Escribe quién recibe el equipo',
    );
    assert.equal(
      error(validarPrestamoNuevo(prestamo({ persona: 'a'.repeat(101) }), HOY)),
      'El nombre no puede pasar de 100 caracteres',
    );
  });

  test('la nota tiene un largo máximo', () => {
    assert.equal(
      error(validarPrestamoNuevo(prestamo({ nota: 'a'.repeat(501) }), HOY)),
      'La nota no puede pasar de 500 caracteres',
    );
  });
});

describe('validarCorreccion', () => {
  test('sin fecha ni nota no hay nada que corregir', () => {
    assert.equal(error(validarCorreccion({})), 'No hay nada que corregir');
    assert.equal(error(validarCorreccion({ motivo: 'x' })), 'No hay nada que corregir');
  });

  test('vaciar la nota es una corrección válida', () => {
    assert.deepEqual(validarCorreccion({ nota: null }), { datos: { nota: null, motivo: null } });
  });

  test('la nueva fecha prevista no tiene límite hacia atrás', () => {
    assert.deepEqual(validarCorreccion({ fechaPrevista: '2020-01-01', motivo: '  Error ' }), {
      datos: { fechaPrevista: '2020-01-01', motivo: 'Error' },
    });
  });

  test('una nota en blanco se guarda como null', () => {
    assert.deepEqual(validarCorreccion({ nota: '   ' }), { datos: { nota: null, motivo: null } });
  });
});

describe('leerIdPrestamo', () => {
  test('acepta enteros positivos que caben en la base', () => {
    assert.equal(leerIdPrestamo('12'), 12);
    for (const texto of ['abc', '0', '1.5', '-3', '2147483648', '']) {
      assert.equal(leerIdPrestamo(texto), null, texto);
    }
  });
});

describe('fechas de préstamos', () => {
  test('fechaLegible y sumarDias trabajan con el texto AAAA-MM-DD', () => {
    assert.equal(fechaLegible('2026-12-03'), '3 dic 2026');
    assert.equal(sumarDias('2026-12-28', 7), '2027-01-04');
    assert.equal(sumarDias('2026-03-01', -1), '2026-02-28');
  });
});
