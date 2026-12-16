import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  cambiosDeCuenta,
  cuerpoDeCuentaNueva,
  problemaDeCuentaNueva,
  textoUltimoAcceso,
} from '../src/cuentas.ts';
import type { DatosCuentaNueva } from '../src/cuentas.ts';

const valida: DatosCuentaNueva = {
  nombre: 'Lucía Ajú',
  email: 'lucia.aju@empresa.gt',
  rol: 'encargado',
  passwordTemporal: 'Temporal-12345',
};

describe('problemaDeCuentaNueva', () => {
  test('unos datos completos no tienen problema', () => {
    assert.equal(problemaDeCuentaNueva(valida), null);
  });

  test('avisa del nombre vacío o de solo espacios', () => {
    assert.match(problemaDeCuentaNueva({ ...valida, nombre: '   ' }) ?? '', /nombre/);
  });

  test('avisa de un correo mal escrito', () => {
    for (const email of ['', 'lucia', 'lucia@', 'lucia@empresa', 'lu cia@empresa.gt']) {
      assert.equal(problemaDeCuentaNueva({ ...valida, email }), 'El correo no es válido', email);
    }
  });

  test('la contraseña temporal debe tener entre 10 y 128 caracteres', () => {
    assert.match(problemaDeCuentaNueva({ ...valida, passwordTemporal: 'corta' }) ?? '', /entre 10/);
    assert.match(
      problemaDeCuentaNueva({ ...valida, passwordTemporal: 'x'.repeat(129) }) ?? '',
      /128/,
    );
    assert.equal(problemaDeCuentaNueva({ ...valida, passwordTemporal: 'x'.repeat(10) }), null);
  });
});

describe('cuerpoDeCuentaNueva', () => {
  test('limpia el nombre y pone el correo en minúsculas, sin tocar la contraseña', () => {
    assert.deepEqual(
      cuerpoDeCuentaNueva({
        ...valida,
        nombre: '  Lucía Ajú ',
        email: ' Lucia.Aju@Empresa.GT ',
        passwordTemporal: ' con espacios ',
      }),
      { ...valida, passwordTemporal: ' con espacios ' },
    );
  });
});

describe('cambiosDeCuenta', () => {
  const cuenta = { rol: 'encargado', activo: true } as const;

  test('sin cambios devuelve null', () => {
    assert.equal(cambiosDeCuenta(cuenta, { rol: 'encargado', activo: true }), null);
  });

  test('manda solo lo que cambió', () => {
    assert.deepEqual(cambiosDeCuenta(cuenta, { rol: 'administrador', activo: true }), {
      rol: 'administrador',
    });
    assert.deepEqual(cambiosDeCuenta(cuenta, { rol: 'encargado', activo: false }), {
      activo: false,
    });
    assert.deepEqual(cambiosDeCuenta(cuenta, { rol: 'usuario', activo: false }), {
      rol: 'usuario',
      activo: false,
    });
  });
});

describe('textoUltimoAcceso', () => {
  // Fechas sin zona («2026-12-15T10:30:00» es hora local), igual que las que muestra la pantalla.
  const ahora = new Date('2026-12-15T10:30:00');
  const iso = (local: string) => new Date(local).toISOString();

  test('nunca ha entrado', () => {
    assert.equal(textoUltimoAcceso(null, ahora), 'Nunca');
  });

  test('hoy y ayer llevan la hora local', () => {
    assert.equal(textoUltimoAcceso(iso('2026-12-15T08:12:00'), ahora), 'Hoy 08:12');
    assert.equal(textoUltimoAcceso(iso('2026-12-14T16:40:00'), ahora), 'Ayer 16:40');
  });

  test('antes de ayer lleva solo la fecha, y el año si no es el actual', () => {
    assert.equal(textoUltimoAcceso(iso('2026-10-12T09:00:00'), ahora), '12 oct');
    assert.equal(textoUltimoAcceso(iso('2025-10-12T09:00:00'), ahora), '12 oct 2025');
  });

  test('ayer también cuenta al cruzar el cambio de mes o de año', () => {
    const primero = new Date('2027-01-01T09:00:00');
    assert.equal(textoUltimoAcceso(iso('2026-12-31T23:50:00'), primero), 'Ayer 23:50');
  });
});
