import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import { crearPool } from '../../src/bd.ts';
import type { ConsultaBd } from '../../src/bd.ts';
import { debeRevisar } from '../../src/revision/reloj.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import { revisar } from '../../src/revision/revisar.ts';
import type { ResultadoRevision } from '../../src/revision/revisar.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba } from '../ayudas.ts';
import { borrarCorridasDePrueba, crearAyudasRevision } from '../ayudasRevision.ts';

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
  let datos: Awaited<ReturnType<typeof crearAyudasRevision>>;
  const ejecuciones: number[] = [];

  before(async () => {
    pool = crearPool();
    const usuarioId = (await crearUsuarioDePrueba(pool, ETIQUETA, { rol: 'encargado' })).id;
    datos = await crearAyudasRevision(pool, usuarioId, {
      serie: PREFIJO_SERIE,
      persona: PREFIJO_PERSONA,
    });
  });

  after(async () => {
    await pool.query(`delete from prestamo where id = any($1::int[])`, [datos.prestamos]);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    await borrarCorridasDePrueba(pool, ejecuciones);
    await pool.query(`delete from persona where nombre like '${PREFIJO_PERSONA}%'`);
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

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
    const { prestamoId } = await datos.prestamoVencido();
    const proximo = await datos.dia(-2);
    const pendiente = await datos.nuevoEquipo({ proximo });

    const resultado = await correr();

    assert.deepEqual(
      (await avisosDe('prestamo_id', prestamoId)).map((a) => [a.tipo, a.fecha_referencia]),
      [['prestamo_vencido', await datos.dia(-3)]],
    );
    assert.deepEqual(
      (await avisosDe('equipo_id', pendiente)).map((a) => [a.tipo, a.fecha_referencia]),
      [['mantenimiento_pendiente', proximo]],
    );
    // Cada aviso apunta a una corrida que existe (la de esta prueba o la de otro archivo que corrió
    // a la vez: la revisión mira toda la base).
    assert.ok(resultado.ejecucionId > 0);
  });

  test('repetir la revisión no duplica los avisos', async () => {
    const { prestamoId } = await datos.prestamoVencido();
    const pendiente = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });

    await correr();
    // Tras la primera ya existen, los haya creado ella o la corrida de otro archivo que coincidió.
    const antesPrestamo = await avisosDe('prestamo_id', prestamoId);
    const antesEquipo = await avisosDe('equipo_id', pendiente);
    assert.equal(antesPrestamo.length, 1);
    assert.equal(antesEquipo.length, 1);

    const segunda = await correr();

    // La segunda no duplica nada ni les cambia la corrida que los creó.
    assert.deepEqual(await avisosDe('prestamo_id', prestamoId), antesPrestamo);
    assert.deepEqual(await avisosDe('equipo_id', pendiente), antesEquipo);
    assert.notEqual(segunda.ejecucionId, antesPrestamo[0].ejecucion_id);
  });

  test('no avisa de lo que no está vencido', async () => {
    const devuelto = await datos.nuevoEquipo();
    const idDevuelto = await datos.nuevoPrestamo(devuelto, {
      salida: await datos.dia(-10),
      prevista: await datos.dia(-3),
      devuelto: await datos.dia(-1),
    });
    const venceHoy = await datos.nuevoEquipo();
    const idHoy = await datos.nuevoPrestamo(venceHoy, {
      salida: await datos.dia(-5),
      prevista: datos.hoy,
    });
    const venceManana = await datos.nuevoEquipo();
    const idManana = await datos.nuevoPrestamo(venceManana, {
      salida: await datos.dia(-5),
      prevista: await datos.dia(1),
    });
    const futuro = await datos.nuevoEquipo({ proximo: await datos.dia(30) });
    const enServicio = await datos.nuevoEquipo({
      proximo: await datos.dia(-2),
      estado: EstadoEquipo.EN_MANTENIMIENTO,
    });
    const deBaja = await datos.nuevoEquipo({
      proximo: await datos.dia(-2),
      estado: EstadoEquipo.DE_BAJA,
    });

    await correr();

    for (const id of [idDevuelto, idHoy, idManana]) {
      assert.equal((await avisosDe('prestamo_id', id)).length, 0, `préstamo ${id}`);
    }
    for (const id of [futuro, enServicio, deBaja]) {
      assert.equal((await avisosDe('equipo_id', id)).length, 0, `equipo ${id}`);
    }
  });

  test('un equipo prestado con el mantenimiento vencido sí avisa', async () => {
    const equipoId = await datos.nuevoEquipo({
      proximo: await datos.dia(-2),
      estado: EstadoEquipo.PRESTADO,
    });

    await correr();

    assert.equal((await avisosDe('equipo_id', equipoId)).length, 1);
  });

  test('la corrida queda registrada con sus conteos', async () => {
    await datos.prestamoVencido();
    await datos.nuevoEquipo({ proximo: await datos.dia(-2) });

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
    // Otro archivo de prueba puede borrar sus préstamos (y, en cascada, sus avisos) entre la corrida
    // y esta consulta: a lo sumo quedan menos avisos de los que la corrida creó, nunca más.
    assert.ok(rows[0].avisos <= rows[0].avisos_creados);
    assert.equal(rows[0].avisos_creados, resultado.avisosCreados);
    assert.ok(rows[0].prestamos_vencidos >= 1);
    assert.ok(rows[0].mantenimientos_pendientes >= 1);
    assert.equal(rows[0].prestamos_vencidos, resultado.prestamosVencidos);
    assert.equal(rows[0].mantenimientos_pendientes, resultado.mantenimientosPendientes);
  });

  test('una fecha prevista corregida que sigue vencida crea un aviso nuevo', async () => {
    const { prestamoId } = await datos.prestamoVencido();
    await correr();

    await pool.query(`update prestamo set fecha_prevista = $2::date where id = $1`, [
      prestamoId,
      await datos.dia(-1),
    ]);
    await correr();

    const avisos = await avisosDe('prestamo_id', prestamoId);
    assert.deepEqual(
      avisos.map((a) => a.fecha_referencia),
      [await datos.dia(-3), await datos.dia(-1)],
    );
  });

  test('una base que falla deja la corrida fallida y relanza el error', async () => {
    await datos.prestamoVencido();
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

  // Una corrida legítima que tarda más de 10 minutos la cierra el reloj como «fallida»; al terminar,
  // `revisar` debe dejar el registro diciendo la verdad: «correcta» y sin el error del reloj.
  test('una corrida cerrada como fallida por el reloj termina «correcta» y sin error', async () => {
    await datos.prestamoVencido();
    const cerradaPorElReloj: ConsultaBd = {
      query: (async (texto: string, valores?: unknown[]) => {
        if (texto.includes('insert into aviso')) {
          // Solo ESTA corrida (no cerrarCorridasAtascadas, que cerraría las de otros archivos).
          await pool.query(
            `update ejecucion_revision
                set estado = 'fallida', finalizado_en = now(),
                    error = 'La revisión no terminó (se interrumpió)'
              where id = $1`,
            [valores?.[0]],
          );
        }
        return pool.query(texto, valores);
      }) as ConsultaBd['query'],
    };

    const resultado = await correr(cerradaPorElReloj);

    const { rows } = await pool.query<{
      estado: string;
      error: string | null;
      finalizado_en: Date | null;
    }>(`select estado, error, finalizado_en from ejecucion_revision where id = $1`, [
      resultado.ejecucionId,
    ]);
    assert.equal(rows[0].estado, 'correcta');
    assert.equal(rows[0].error, null);
    assert.notEqual(rows[0].finalizado_en, null);
  });

  // Si alguien elimina un préstamo (o un equipo) justo mientras corre la revisión, esa fila ya no
  // debe avisarse: la corrida termina bien en vez de fallar por la llave foránea del aviso.
  test('después de una corrida que falló, la del día siguiente avisa lo que quedó pendiente', async () => {
    const { prestamoId } = await datos.prestamoVencido();
    const fallaAlAvisar: ConsultaBd = {
      query: ((texto: string, valores?: unknown[]) =>
        texto.includes('insert into aviso')
          ? Promise.reject(new Error('boom'))
          : pool.query(texto, valores)) as ConsultaBd['query'],
    };
    await assert.rejects(revisar(fallaAlAvisar), /boom/);
    const { rows } = await pool.query<{ id: number; iniciado_en: Date }>(
      `select id, iniciado_en from ejecucion_revision
        where estado = 'fallida' and error like '%boom%' order by id desc limit 1`,
    );
    ejecuciones.push(rows[0].id);
    // La corrida fallida no creó ningún aviso (su sentencia se deshizo entera) ...
    const { rows: suyos } = await pool.query<{ n: number }>(
      'select count(*)::int as n from aviso where ejecucion_id = $1',
      [rows[0].id],
    );
    assert.equal(suyos[0].n, 0);

    // ... pero mañana a las 09:00 de Guatemala la de hoy ya no cuenta, y toca revisar otra vez ...
    const mañana = new Date(`${await datos.dia(1)}T15:00:00Z`);
    assert.equal(
      debeRevisar({
        ahora: mañana,
        horaRevision: '06:00',
        zona: 'America/Guatemala',
        ultimaCorrida: rows[0].iniciado_en,
      }),
      true,
    );
    // ... y esa revisión encuentra y avisa lo que había quedado pendiente.
    await correr();
    assert.equal((await avisosDe('prestamo_id', prestamoId)).length, 1);
  });

  test('un préstamo eliminado mientras corre la revisión no hace fallar la corrida', async () => {
    const { prestamoId } = await datos.prestamoVencido();
    const otraConexion = await pool.connect();
    try {
      await otraConexion.query('begin');
      await otraConexion.query('delete from prestamo where id = $1', [prestamoId]);

      // La revisión arranca con el borrado aún sin confirmar (todavía ve el préstamo) ...
      const corrida = correr();
      await new Promise((resolver) => setTimeout(resolver, 200));
      // ... y el borrado se confirma antes de que ella termine.
      await otraConexion.query('commit');

      await corrida;
    } finally {
      otraConexion.release();
    }
    assert.equal((await avisosDe('prestamo_id', prestamoId)).length, 0);
  });

  test('un equipo eliminado mientras corre la revisión no hace fallar la corrida', async () => {
    const equipoId = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
    const otraConexion = await pool.connect();
    try {
      await otraConexion.query('begin');
      await otraConexion.query('delete from equipo where id = $1', [equipoId]);

      const corrida = correr();
      await new Promise((resolver) => setTimeout(resolver, 200));
      await otraConexion.query('commit');

      await corrida;
    } finally {
      otraConexion.release();
    }
    assert.equal((await avisosDe('equipo_id', equipoId)).length, 0);
  });

  test('dos revisiones a la vez no duplican', async () => {
    const { prestamoId } = await datos.prestamoVencido();
    const pendiente = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });

    await Promise.all([correr(), correr()]);

    assert.equal((await avisosDe('prestamo_id', prestamoId)).length, 1);
    assert.equal((await avisosDe('equipo_id', pendiente)).length, 1);
  });
});
