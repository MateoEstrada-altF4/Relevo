import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crearPool } from '../src/bd.ts';
import { crearEsquemaAislado } from './esquemaAislado.ts';

test('el esquema aislado trae las tablas, queda aparte del esquema compartido y se borra', async () => {
  const aislado = await crearEsquemaAislado();
  try {
    const { rows } = await aislado.pool.query<{ n: number; usuarios: number; roles: number }>(
      `select (select count(*)::int from configuracion) as n,
              (select count(*)::int from usuario) as usuarios,
              (select count(*)::int from rol) as roles`,
    );
    assert.deepEqual(rows[0], { n: 1, usuarios: 0, roles: 3 });
  } finally {
    await aislado.borrar();
  }
  const comprobador = crearPool();
  try {
    const { rows } = await comprobador.query(
      `select 1 from information_schema.schemata where schema_name = $1`,
      [aislado.nombre],
    );
    assert.equal(rows.length, 0);
  } finally {
    await comprobador.end();
  }
});
