import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { leerId } from '../src/validacion.ts';

// El :id de las URLs (equipos, préstamos y los que vengan), con valores sueltos.
describe('leerId', () => {
  test('lee un entero positivo que cabe en la columna', () => {
    assert.equal(leerId('42'), 42);
    assert.equal(leerId('2147483647'), 2_147_483_647);
  });

  test('cualquier otra cosa es un id imposible: null', () => {
    for (const texto of ['0', '-1', '-3', '1.5', 'abc', '2147483648', '']) {
      assert.equal(leerId(texto), null, texto);
    }
  });
});
