import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { cargarDemo } from '../src/demo.ts';
import { sembrarUsuarios } from '../src/semilla.ts';
import { crearEsquemaAislado } from './esquemaAislado.ts';
import type { EsquemaAislado } from './esquemaAislado.ts';

const DOMINIO = 'demo-prueba.test';
const PASSWORDS = {
  administrador: 'Admin-de-prueba-1',
  encargado: 'Encargado-de-prueba-2',
  usuario: 'Usuario-de-prueba-3',
};

describe('datos de demostración', () => {
  let aislado: EsquemaAislado;

  beforeEach(async () => {
    aislado = await crearEsquemaAislado();
  });
  afterEach(async () => {
    await aislado.borrar();
  });

  const sembrar = () => sembrarUsuarios(aislado.pool, { passwords: PASSWORDS, dominio: DOMINIO });

  const contar = async (sql: string): Promise<number> => {
    const { rows } = await aislado.pool.query<{ n: number }>(`select count(*)::int as n ${sql}`);
    return rows[0].n;
  };

  test('sin las cuentas de desarrollo no carga nada y dice qué falta', async () => {
    await assert.rejects(cargarDemo(aislado.pool, { dominio: DOMINIO }), /bd:semilla/);
    assert.equal(await contar('from equipo'), 0);
  });

  test('deja algo que mostrar en cada pantalla del demo', async () => {
    await sembrar();
    await cargarDemo(aislado.pool, { dominio: DOMINIO });

    for (const estado of ['disponible', 'prestado', 'en_mantenimiento', 'de_baja']) {
      assert.ok((await contar(`from equipo where estado = '${estado}'`)) > 0, estado);
    }
    assert.ok((await contar('from prestamo where fecha_devolucion is not null')) > 0);
    assert.ok((await contar("from aviso where tipo = 'prestamo_vencido'")) >= 2);
    assert.ok((await contar("from aviso where tipo = 'mantenimiento_pendiente'")) >= 1);
    assert.equal(await contar("from solicitud where estado = 'en_revision'"), 1);
    const { rows } = await aislado.pool.query('select distinct accion from auditoria order by 1');
    assert.deepEqual(
      rows.map((f) => f.accion),
      ['baja_equipo', 'corregir_fecha', 'eliminar_prestamo'],
    );
    // La cuenta Usuario ve préstamos propios, y uno de ellos vencido.
    const delUsuario = `from prestamo p join persona pe on pe.id = p.persona_id
                        where pe.usuario_id is not null and p.fecha_devolucion is null`;
    assert.ok((await contar(delUsuario)) >= 2);
    assert.ok((await contar(`${delUsuario} and p.fecha_prevista < current_date`)) >= 1);
  });

  test('con equipos ya registrados se niega y no toca nada', async () => {
    await sembrar();
    await cargarDemo(aislado.pool, { dominio: DOMINIO });
    const antes = await contar('from prestamo');

    await assert.rejects(cargarDemo(aislado.pool, { dominio: DOMINIO }), /ya tiene equipos/);
    assert.equal(await contar('from prestamo'), antes);
  });

  test('si algo falla a la mitad, no queda nada a medias', async () => {
    await sembrar();
    await aislado.pool.query("delete from tipo_equipo where nombre = 'cable'");

    await assert.rejects(cargarDemo(aislado.pool, { dominio: DOMINIO }));
    assert.equal(await contar('from equipo'), 0);
    assert.equal(await contar('from prestamo'), 0);
  });
});
