import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import { crearPool } from '../../src/bd.ts';
import type { ConsultaBd } from '../../src/bd.ts';
import { crearEquipo } from '../../src/equipos/datos.ts';
import { revisar } from '../../src/revision/revisar.ts';
import type { ResultadoRevision } from '../../src/revision/revisar.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba } from '../ayudas.ts';

const ETIQUETA = 'revision';
// Los equipos y las personas de prueba llevan estos prefijos para poder borrarlos.
const PREFIJO_SERIE = 'prueba-revision-';
const PREFIJO_PERSONA = 'Persona prueba revision ';

interface FilaAviso {
  id: number;
  tipo: string;
  fecha_referencia: string;
  ejecucion_id: number;
}

// La revisión mira TODA la base, así que estas pruebas solo comprueban SUS filas: el total de
// avisos o de préstamos vencidos de la base no es fijo (otras pruebas o datos de desarrollo).
describe('revisar', () => {
  let pool: pg.Pool;
  let usuarioId: number;
  let hoy: string;
  const prestamos: number[] = [];
  const ejecuciones: number[] = [];

  before(async () => {
    pool = crearPool();
    usuarioId = (await crearUsuarioDePrueba(pool, ETIQUETA, { rol: 'encargado' })).id;
    // El «hoy» de la revisión: la fecha en la zona de la tabla configuracion. Así las fechas de
    // estas pruebas coinciden con las de la revisión a cualquier hora del día.
    const { rows } = await pool.query<{ hoy: string }>(
      `select (now() at time zone zona_horaria)::date::text as hoy from configuracion`,
    );
    hoy = rows[0].hoy;
  });

  after(async () => {
    await pool.query(`delete from prestamo where id = any($1::int[])`, [prestamos]);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    // Las corridas que dejaron avisos de otras pruebas se quedan: la base no deja borrarlas.
    await pool.query(
      `delete from ejecucion_revision e
        where e.id = any($1::int[])
          and not exists (select 1 from aviso a where a.ejecucion_id = e.id)`,
      [ejecuciones],
    );
    await pool.query(`delete from persona where nombre like '${PREFIJO_PERSONA}%'`);
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

  // La fecha de hoy más (o menos) unos días, en texto AAAA-MM-DD.
  async function dia(desdeHoy: number): Promise<string> {
    const { rows } = await pool.query<{ d: string }>(`select ($1::date + $2::int)::text as d`, [
      hoy,
      desdeHoy,
    ]);
    return rows[0].d;
  }

  async function nuevoEquipo(
    datos: { proximo?: string; estado?: 'prestado' | 'en_mantenimiento' | 'de_baja' } = {},
  ): Promise<number> {
    const resultado = await crearEquipo(pool, {
      tipo: 'laptop',
      numeroSerie: `${PREFIJO_SERIE}${randomUUID().slice(0, 8)}`,
      proximoMantenimiento: datos.proximo,
    });
    assert.ok('equipo' in resultado, JSON.stringify(resultado));
    const id = resultado.equipo.id;
    if (datos.estado === 'de_baja') {
      await pool.query(
        `update equipo set estado = 'de_baja', dado_de_baja_en = now() where id = $1`,
        [id],
      );
    } else if (datos.estado) {
      await pool.query(`update equipo set estado = $2 where id = $1`, [id, datos.estado]);
    }
    return id;
  }

  async function nuevoPrestamo(
    equipoId: number,
    fechas: { salida: string; prevista: string; devuelto?: string },
  ): Promise<number> {
    const persona = await pool.query<{ id: number }>(
      `insert into persona (nombre) values ($1) returning id`,
      [`${PREFIJO_PERSONA}${randomUUID().slice(0, 8)}`],
    );
    const { rows } = await pool.query<{ id: number }>(
      `insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista,
                             fecha_devolucion, devolucion_registrada_por)
       values ($1, $2, $3, $4::date, $5::date, $6::date,
               case when $6::date is null then null else $3::int end)
       returning id`,
      [equipoId, persona.rows[0].id, usuarioId, fechas.salida, fechas.prevista, fechas.devuelto],
    );
    prestamos.push(rows[0].id);
    return rows[0].id;
  }

  // Un préstamo vencido: salió hace 10 días y debía volver hace 3.
  async function prestamoVencido(): Promise<{ equipoId: number; prestamoId: number }> {
    const equipoId = await nuevoEquipo();
    const prestamoId = await nuevoPrestamo(equipoId, {
      salida: await dia(-10),
      prevista: await dia(-3),
    });
    return { equipoId, prestamoId };
  }

  async function correr(bd: ConsultaBd = pool): Promise<ResultadoRevision> {
    const resultado = await revisar(bd);
    ejecuciones.push(resultado.ejecucionId);
    return resultado;
  }

  async function avisosDe(columna: 'prestamo_id' | 'equipo_id', id: number): Promise<FilaAviso[]> {
    const { rows } = await pool.query<FilaAviso>(
      `select id, tipo, fecha_referencia::text as fecha_referencia, ejecucion_id
         from aviso where ${columna} = $1 order by id`,
      [id],
    );
    return rows;
  }

  test('crea el aviso de un préstamo vencido y el de un mantenimiento pendiente', async () => {
    const { prestamoId } = await prestamoVencido();
    const proximo = await dia(-2);
    const pendiente = await nuevoEquipo({ proximo });

    const resultado = await correr();

    assert.deepEqual(
      (await avisosDe('prestamo_id', prestamoId)).map((a) => [
        a.tipo,
        a.fecha_referencia,
        a.ejecucion_id,
      ]),
      [['prestamo_vencido', await dia(-3), resultado.ejecucionId]],
    );
    assert.deepEqual(
      (await avisosDe('equipo_id', pendiente)).map((a) => [
        a.tipo,
        a.fecha_referencia,
        a.ejecucion_id,
      ]),
      [['mantenimiento_pendiente', proximo, resultado.ejecucionId]],
    );
  });

  test('repetir la revisión no duplica los avisos', async () => {
    const { prestamoId } = await prestamoVencido();
    const pendiente = await nuevoEquipo({ proximo: await dia(-2) });

    const primera = await correr();
    const segunda = await correr();

    const delPrestamo = await avisosDe('prestamo_id', prestamoId);
    const delEquipo = await avisosDe('equipo_id', pendiente);
    assert.equal(delPrestamo.length, 1);
    assert.equal(delEquipo.length, 1);
    // Siguen apuntando a la corrida que los creó, no a la segunda.
    assert.equal(delPrestamo[0].ejecucion_id, primera.ejecucionId);
    assert.equal(delEquipo[0].ejecucion_id, primera.ejecucionId);
    assert.notEqual(segunda.ejecucionId, primera.ejecucionId);
  });

  test('no avisa de lo que no está vencido', async () => {
    const devuelto = await nuevoEquipo();
    const idDevuelto = await nuevoPrestamo(devuelto, {
      salida: await dia(-10),
      prevista: await dia(-3),
      devuelto: await dia(-1),
    });
    const venceHoy = await nuevoEquipo();
    const idHoy = await nuevoPrestamo(venceHoy, { salida: await dia(-5), prevista: hoy });
    const venceManana = await nuevoEquipo();
    const idManana = await nuevoPrestamo(venceManana, {
      salida: await dia(-5),
      prevista: await dia(1),
    });
    const futuro = await nuevoEquipo({ proximo: await dia(30) });
    const enServicio = await nuevoEquipo({ proximo: await dia(-2), estado: 'en_mantenimiento' });
    const deBaja = await nuevoEquipo({ proximo: await dia(-2), estado: 'de_baja' });

    await correr();

    for (const id of [idDevuelto, idHoy, idManana]) {
      assert.equal((await avisosDe('prestamo_id', id)).length, 0, `préstamo ${id}`);
    }
    for (const id of [futuro, enServicio, deBaja]) {
      assert.equal((await avisosDe('equipo_id', id)).length, 0, `equipo ${id}`);
    }
  });

  test('un equipo prestado con el mantenimiento vencido sí avisa', async () => {
    const equipoId = await nuevoEquipo({ proximo: await dia(-2), estado: 'prestado' });

    await correr();

    assert.equal((await avisosDe('equipo_id', equipoId)).length, 1);
  });

  test('la corrida queda registrada con sus conteos', async () => {
    await prestamoVencido();
    await nuevoEquipo({ proximo: await dia(-2) });

    const resultado = await correr();

    const { rows } = await pool.query<{
      estado: string;
      finalizado_en: Date | null;
      avisos_creados: number;
      prestamos_vencidos: number;
      mantenimientos_pendientes: number;
      avisos: number;
    }>(
      `select estado, finalizado_en, avisos_creados, prestamos_vencidos, mantenimientos_pendientes,
              (select count(*)::int from aviso where ejecucion_id = e.id) as avisos
         from ejecucion_revision e where id = $1`,
      [resultado.ejecucionId],
    );
    assert.equal(rows[0].estado, 'correcta');
    assert.ok(rows[0].finalizado_en);
    assert.equal(rows[0].avisos_creados, rows[0].avisos);
    assert.equal(rows[0].avisos_creados, resultado.avisosCreados);
    assert.ok(rows[0].prestamos_vencidos >= 1);
    assert.ok(rows[0].mantenimientos_pendientes >= 1);
    assert.equal(rows[0].prestamos_vencidos, resultado.prestamosVencidos);
    assert.equal(rows[0].mantenimientos_pendientes, resultado.mantenimientosPendientes);
  });

  test('una fecha prevista corregida que sigue vencida crea un aviso nuevo', async () => {
    const { prestamoId } = await prestamoVencido();
    await correr();

    await pool.query(`update prestamo set fecha_prevista = $2::date where id = $1`, [
      prestamoId,
      await dia(-1),
    ]);
    await correr();

    const avisos = await avisosDe('prestamo_id', prestamoId);
    assert.deepEqual(
      avisos.map((a) => a.fecha_referencia),
      [await dia(-3), await dia(-1)],
    );
  });

  test('una base que falla deja la corrida fallida y relanza el error', async () => {
    await prestamoVencido();
    const fallaAlAvisar: ConsultaBd = {
      query: ((texto: string, valores?: unknown[]) =>
        texto.includes('insert into aviso')
          ? Promise.reject(new Error('boom'))
          : pool.query(texto, valores)) as ConsultaBd['query'],
    };

    await assert.rejects(revisar(fallaAlAvisar), /boom/);

    const { rows } = await pool.query<{ id: number; estado: string; error: string }>(
      `select id, estado, error from ejecucion_revision
        where estado = 'fallida' and error like '%boom%' order by id desc limit 1`,
    );
    assert.equal(rows.length, 1);
    ejecuciones.push(rows[0].id);
    assert.match(rows[0].error, /boom/);
  });

  test('dos revisiones a la vez no duplican', async () => {
    const { prestamoId } = await prestamoVencido();
    const pendiente = await nuevoEquipo({ proximo: await dia(-2) });

    await Promise.all([correr(), correr()]);

    assert.equal((await avisosDe('prestamo_id', prestamoId)).length, 1);
    assert.equal((await avisosDe('equipo_id', pendiente)).length, 1);
  });
});
