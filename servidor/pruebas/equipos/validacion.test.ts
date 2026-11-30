import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  leerIdEquipo,
  validarCambiosEquipo,
  validarEquipoNuevo,
  validarFiltros,
  validarMotivoBaja,
} from '../../src/equipos/validacion.ts';
import type { Lectura } from '../../src/validacion.ts';

// Pruebas de la validación de equipos con valores sueltos: sin servidor ni base.
function error<T>(lectura: Lectura<T>): string {
  assert.ok('error' in lectura, 'se esperaba un error');
  return lectura.error;
}

describe('validarEquipoNuevo', () => {
  test('acepta un equipo completo y limpia los espacios del tipo y la serie', () => {
    const lectura = validarEquipoNuevo({
      tipo: '  laptop ',
      numero: 3,
      numeroSerie: ' SN-1 ',
      frecuenciaMantenimientoMeses: 6,
      ultimoMantenimiento: '2026-01-15',
      proximoMantenimiento: '2026-07-15',
    });
    assert.deepEqual(lectura, {
      datos: {
        tipo: 'laptop',
        numero: 3,
        numeroSerie: 'SN-1',
        frecuenciaMantenimientoMeses: 6,
        ultimoMantenimiento: '2026-01-15',
        proximoMantenimiento: '2026-07-15',
      },
    });
  });

  test('con solo el tipo, no agrega los campos que no llegaron', () => {
    assert.deepEqual(validarEquipoNuevo({ tipo: 'cable' }), { datos: { tipo: 'cable' } });
  });

  test('el tipo es obligatorio, y si llega debe ser un texto válido', () => {
    assert.equal(error(validarEquipoNuevo({})), 'El tipo de equipo es obligatorio');
    assert.equal(error(validarEquipoNuevo('texto')), 'El tipo de equipo es obligatorio');
    for (const tipo of [5, '   ', 'x'.repeat(31), null]) {
      assert.equal(error(validarEquipoNuevo({ tipo })), 'El tipo de equipo no es válido');
    }
  });

  test('el número es un entero mayor que 0 que cabe en la base', () => {
    for (const numero of [0, -1, 1.5, '3', 2_147_483_648]) {
      assert.equal(
        error(validarEquipoNuevo({ tipo: 'laptop', numero })),
        'El número debe ser un entero mayor que 0',
      );
    }
  });

  test('la serie y la frecuencia aceptan null para dejarlas vacías', () => {
    const lectura = validarEquipoNuevo({
      tipo: 'laptop',
      numeroSerie: null,
      frecuenciaMantenimientoMeses: null,
    });
    assert.deepEqual(lectura, {
      datos: { tipo: 'laptop', numeroSerie: null, frecuenciaMantenimientoMeses: null },
    });
  });

  test('rechaza una serie vacía o demasiado larga y una frecuencia fuera de rango', () => {
    for (const numeroSerie of ['  ', 'x'.repeat(51)]) {
      assert.match(error(validarEquipoNuevo({ tipo: 'laptop', numeroSerie })), /número de serie/);
    }
    for (const frecuenciaMantenimientoMeses of [0, 1201, 2.5]) {
      assert.match(
        error(validarEquipoNuevo({ tipo: 'laptop', frecuenciaMantenimientoMeses })),
        /frecuencia de mantenimiento/,
      );
    }
  });

  test('las fechas deben ser AAAA-MM-DD y existir de verdad', () => {
    for (const fecha of ['2026-02-30', '15/01/2026', '2026-1-5', 20260115]) {
      assert.equal(
        error(validarEquipoNuevo({ tipo: 'laptop', ultimoMantenimiento: fecha })),
        'Las fechas de mantenimiento deben ser AAAA-MM-DD',
      );
    }
  });

  test('el próximo mantenimiento debe ir después del último', () => {
    for (const proximo of ['2026-01-15', '2026-01-01']) {
      assert.equal(
        error(
          validarEquipoNuevo({
            tipo: 'laptop',
            ultimoMantenimiento: '2026-01-15',
            proximoMantenimiento: proximo,
          }),
        ),
        'El próximo mantenimiento debe ser posterior al último',
      );
    }
  });
});

describe('validarCambiosEquipo', () => {
  test('acepta un solo campo, sin exigir el tipo', () => {
    assert.deepEqual(validarCambiosEquipo({ numero: 7 }), { datos: { numero: 7 } });
  });

  test('sin campos conocidos no hay nada que cambiar', () => {
    for (const cuerpo of [{}, { otro: 1 }, null, []]) {
      assert.equal(error(validarCambiosEquipo(cuerpo)), 'No hay nada que cambiar');
    }
  });

  test('revisa los campos igual que al crear', () => {
    assert.equal(error(validarCambiosEquipo({ tipo: '' })), 'El tipo de equipo no es válido');
  });
});

describe('validarFiltros', () => {
  test('acepta un tipo y un estado conocidos, o ninguno', () => {
    assert.deepEqual(validarFiltros({}), { datos: {} });
    assert.deepEqual(validarFiltros({ tipo: 'laptop', estado: 'prestado' }), {
      datos: { tipo: 'laptop', estado: 'prestado' },
    });
  });

  test('rechaza un estado desconocido y un tipo repetido (?tipo=a&tipo=b)', () => {
    assert.match(error(validarFiltros({ estado: 'perdido' })), /El estado debe ser uno de/);
    assert.equal(error(validarFiltros({ tipo: ['a', 'b'] })), 'El filtro de tipo no es válido');
  });
});

describe('leerIdEquipo', () => {
  test('lee un entero positivo que cabe en la columna', () => {
    assert.equal(leerIdEquipo('42'), 42);
    assert.equal(leerIdEquipo('2147483647'), 2_147_483_647);
  });

  test('cualquier otra cosa es un id imposible: null', () => {
    for (const texto of ['0', '-1', '1.5', 'abc', '2147483648', '']) {
      assert.equal(leerIdEquipo(texto), null, texto);
    }
  });
});

describe('validarMotivoBaja', () => {
  test('devuelve el motivo sin espacios sobrantes', () => {
    assert.deepEqual(validarMotivoBaja({ motivo: '  Pantalla rota ' }), {
      datos: 'Pantalla rota',
    });
  });

  test('rechaza un motivo ausente, vacío o de más de 500 caracteres', () => {
    for (const cuerpo of [{}, { motivo: '   ' }, { motivo: 'x'.repeat(501) }, { motivo: 3 }]) {
      assert.match(error(validarMotivoBaja(cuerpo)), /motivo de la baja es obligatorio/);
    }
  });
});
