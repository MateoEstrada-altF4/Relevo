import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ConsultaBd } from '../../src/bd.ts';
import { eliminarPrestamo } from '../../src/prestamos/datos.ts';

// La limpieza de la persona al eliminar un préstamo, con una base falsa: el segundo paso falla
// con algo que no es la llave foránea (una conexión que se cae) y eso no se puede provocar a
// voluntad con la base real.

// Base falsa: la sentencia que borra el préstamo sale bien; la que borra la persona lanza `error`.
function baseConLimpiezaQueFalla(error: Error) {
  const consultas: string[] = [];
  const bd = {
    async query(texto: string) {
      consultas.push(texto);
      if (texto.includes('delete from persona')) throw error;
      return { rows: [{ persona_id: 5 }], rowCount: 1 };
    },
  } as unknown as ConsultaBd;
  return { bd, consultas };
}

describe('eliminarPrestamo con una base falsa', () => {
  test('si falla la limpieza de la persona, el préstamo ya borrado se da por eliminado', async () => {
    const { bd, consultas } = baseConLimpiezaQueFalla(new Error('connection terminated'));
    const registro = console.error;
    const avisos: unknown[][] = [];
    console.error = (...args: unknown[]) => void avisos.push(args);
    try {
      assert.equal(await eliminarPrestamo(bd, 1, 'Error', 2), 'eliminado');
    } finally {
      console.error = registro;
    }
    assert.equal(consultas.length, 2);
    assert.equal(avisos.length, 1, 'el fallo de la limpieza queda en el log');
  });

  test('si la persona la acaba de usar otro registro (llave foránea), se ignora sin avisar', async () => {
    const llave = Object.assign(new Error('fk'), { code: '23503' });
    const { bd } = baseConLimpiezaQueFalla(llave);
    const registro = console.error;
    const avisos: unknown[][] = [];
    console.error = (...args: unknown[]) => void avisos.push(args);
    try {
      assert.equal(await eliminarPrestamo(bd, 1, 'Error', 2), 'eliminado');
    } finally {
      console.error = registro;
    }
    assert.equal(avisos.length, 0);
  });
});
