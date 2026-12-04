import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { revisar } from '../../src/revision/revisar.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba } from '../ayudas.ts';
import { borrarCorridasDePrueba, crearAyudasRevision } from '../ayudasRevision.ts';

const ETIQUETA = 'resolucion';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
// Los equipos y las personas de prueba llevan estos prefijos para poder borrarlos.
const PREFIJO_SERIE = 'prueba-resolucion-';
const PREFIJO_PERSONA = 'Persona prueba resolucion ';

interface FilaAviso {
  resuelto_en: Date | null;
  mantenimiento_id: number | null;
}

// Devolver un préstamo y registrar un mantenimiento resuelven sus avisos. La base se comparte con
// otros archivos y la revisión mira TODA la base: aquí solo se miran las filas propias.
describe('resolver avisos al devolver y al mantener', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  let datos: Awaited<ReturnType<typeof crearAyudasRevision>>;
  let cookie: string;
  const ejecuciones: number[] = [];

  before(async () => {
    pool = crearPool();
    const app = crearApp({ pool, limiteLogin: LIMITE_ALTO });
    await new Promise<void>((resolve) => {
      servidor = app.listen(0, () => {
        url = `http://localhost:${(servidor.address() as AddressInfo).port}`;
        resolve();
      });
    });
    const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, { rol: 'encargado' as Rol });
    cookie = await iniciarSesion(cuenta.email, cuenta.password);
    datos = await crearAyudasRevision(pool, cuenta.id, {
      serie: PREFIJO_SERIE,
      persona: PREFIJO_PERSONA,
    });
  });

  after(async () => {
    servidor.close();
    await pool.query(`delete from prestamo where id = any($1::int[])`, [datos.prestamos]);
    await pool.query(
      `delete from mantenimiento
        where equipo_id in (select id from equipo where numero_serie like '${PREFIJO_SERIE}%')`,
    );
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    await borrarCorridasDePrueba(pool, ejecuciones);
    await pool.query(`delete from persona where nombre like '${PREFIJO_PERSONA}%'`);
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

  async function iniciarSesion(email: string, password: string): Promise<string> {
    const r = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.getSetCookie()[0] ?? '').split(';')[0];
  }

  async function post(ruta: string, cuerpo: unknown) {
    const r = await fetch(`${url}${ruta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(cuerpo),
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? JSON.parse(texto) : null };
  }

  async function correr() {
    const resultado = await revisar(pool);
    ejecuciones.push(resultado.ejecucionId);
    return resultado;
  }

  async function devolver(prestamoId: number) {
    return post(`/api/prestamos/${prestamoId}/devolucion`, { fechaDevolucion: await datos.dia(0) });
  }

  async function mantener(equipoId: number, fecha: string) {
    return post(`/api/equipos/${equipoId}/mantenimiento`, { fecha, descripcion: 'Servicio' });
  }

  async function avisoDe(columna: 'prestamo_id' | 'equipo_id', id: number): Promise<FilaAviso> {
    const { rows } = await pool.query<FilaAviso>(
      `select resuelto_en, mantenimiento_id from aviso where ${columna} = $1`,
      [id],
    );
    assert.equal(rows.length, 1, `debía haber un aviso de ${columna} ${id}`);
    return rows[0];
  }

  describe('al devolver un préstamo', () => {
    test('se resuelve el aviso de ese préstamo y no el de otro', async () => {
      const a = await datos.prestamoVencido();
      const b = await datos.prestamoVencido();
      await correr();

      assert.equal((await devolver(a.prestamoId)).estado, 200);

      assert.ok((await avisoDe('prestamo_id', a.prestamoId)).resuelto_en);
      assert.equal((await avisoDe('prestamo_id', b.prestamoId)).resuelto_en, null);
    });

    test('dos devoluciones a la vez: una gana, la otra recibe 409, y se resuelve una sola vez', async () => {
      const { prestamoId } = await datos.prestamoVencido();
      await correr();

      const resultados = await Promise.all([devolver(prestamoId), devolver(prestamoId)]);

      assert.deepEqual(resultados.map((r) => r.estado).sort(), [200, 409]);
      const primera = (await avisoDe('prestamo_id', prestamoId)).resuelto_en;
      assert.ok(primera);
      await new Promise((resolver) => setTimeout(resolver, 30));
      // Leerlo otra vez da la misma fecha: nada lo volvió a resolver.
      assert.deepEqual((await avisoDe('prestamo_id', prestamoId)).resuelto_en, primera);
    });
  });

  describe('devolver otra vez, después', () => {
    test('una segunda devolución no cambia la fecha en que se resolvió el aviso', async () => {
      const { prestamoId } = await datos.prestamoVencido();
      await correr();
      assert.equal((await devolver(prestamoId)).estado, 200);
      const primera = (await avisoDe('prestamo_id', prestamoId)).resuelto_en;
      assert.ok(primera);
      await new Promise((resolver) => setTimeout(resolver, 30));

      assert.equal((await devolver(prestamoId)).estado, 409);

      assert.deepEqual((await avisoDe('prestamo_id', prestamoId)).resuelto_en, primera);
    });
  });

  describe('al registrar un mantenimiento', () => {
    test('se resuelve el aviso del equipo y queda anotado cuál fue el mantenimiento', async () => {
      const equipoId = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
      await correr();

      const r = await mantener(equipoId, await datos.dia(0));

      assert.equal(r.estado, 201);
      const aviso = await avisoDe('equipo_id', equipoId);
      assert.ok(aviso.resuelto_en);
      assert.equal(aviso.mantenimiento_id, r.cuerpo.mantenimiento.id);
    });

    test('con frecuencia, el equipo queda con un próximo nuevo y el aviso se resuelve', async () => {
      const equipoId = await datos.nuevoEquipo({
        ultimo: await datos.dia(-20),
        proximo: await datos.dia(-2),
        frecuencia: 6,
      });
      await correr();

      assert.equal((await mantener(equipoId, await datos.dia(0))).estado, 201);

      assert.ok((await avisoDe('equipo_id', equipoId)).resuelto_en);
    });

    test('un mantenimiento anterior al último no mueve el calendario y no resuelve el aviso', async () => {
      const equipoId = await datos.nuevoEquipo({
        ultimo: await datos.dia(-20),
        proximo: await datos.dia(-2),
      });
      await correr();

      // Se anota tarde algo viejo: las fechas del equipo no se mueven.
      assert.equal((await mantener(equipoId, await datos.dia(-30))).estado, 201);

      const aviso = await avisoDe('equipo_id', equipoId);
      assert.equal(aviso.resuelto_en, null);
      assert.equal(aviso.mantenimiento_id, null);
    });

    test('una fecha igual a la del último, sin frecuencia, tampoco mueve el calendario', async () => {
      const equipoId = await datos.nuevoEquipo({
        ultimo: await datos.dia(-20),
        proximo: await datos.dia(-2),
      });
      await correr();

      assert.equal((await mantener(equipoId, await datos.dia(-20))).estado, 201);

      assert.equal((await avisoDe('equipo_id', equipoId)).resuelto_en, null);
    });
  });
});
