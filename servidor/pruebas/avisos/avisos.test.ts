import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import { revisar } from '../../src/revision/revisar.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba } from '../ayudas.ts';
import { borrarCorridasDePrueba, crearAyudasRevision, TIPO_DE_PRUEBA } from '../ayudasRevision.ts';

const ETIQUETA = 'avisos';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
// Los equipos y las personas de prueba llevan estos prefijos para poder borrarlos.
const PREFIJO_SERIE = 'prueba-avisos-';
const PREFIJO_PERSONA = 'Persona prueba avisos ';

interface AvisoDeLista {
  id: number;
  tipo: string;
  fechaReferencia: string;
  diasDeRetraso: number;
  equipo: { id: number; tipo: string; numero: number };
  prestamo: { id: number; persona: string } | null;
}

interface Cuerpo {
  avisos?: AvisoDeLista[];
  total?: number;
  ultimaRevision?: {
    iniciadoEn: string;
    estado: string;
    avisosCreados: number;
    error: string | null;
  } | null;
  zonaHoraria?: string;
  ejecucion?: {
    id: number;
    prestamosVencidos: number;
    mantenimientosPendientes: number;
    avisosCreados: number;
  };
  error?: string;
}

// La base se comparte con otras pruebas y con datos de desarrollo: aquí solo se miran las filas
// propias (los avisos de los equipos que crea cada prueba).
describe('/api/avisos con la base de datos real', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  let datos: Awaited<ReturnType<typeof crearAyudasRevision>>;
  let usuarioId: number;
  const cookies = {} as Record<Rol, string>;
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
    for (const rol of ['administrador', 'encargado', 'usuario'] as const) {
      const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, { rol });
      if (rol === 'encargado') usuarioId = cuenta.id;
      cookies[rol] = await iniciarSesion(cuenta.email, cuenta.password);
    }
    datos = await crearAyudasRevision(pool, usuarioId, {
      serie: PREFIJO_SERIE,
      persona: PREFIJO_PERSONA,
    });
  });

  after(async () => {
    servidor.close();
    await pool.query(`delete from prestamo where id = any($1::int[])`, [datos.prestamos]);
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

  async function pedir(metodo: string, ruta: string, cookie?: string) {
    const r = await fetch(`${url}${ruta}`, {
      method: metodo,
      headers: cookie ? { cookie } : {},
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: (texto ? JSON.parse(texto) : null) as Cuerpo | null };
  }

  // Ejecuta la revisión a mano (como lo hace el botón) y recuerda la corrida para borrarla al
  // terminar: la crea el servidor, no la prueba.
  async function revisarAMano(cookie: string) {
    const r = await pedir('POST', '/api/avisos/revision', cookie);
    if (r.cuerpo?.ejecucion) ejecuciones.push(r.cuerpo.ejecucion.id);
    return r;
  }

  async function correr() {
    const resultado = await revisar(pool);
    ejecuciones.push(resultado.ejecucionId);
    return resultado;
  }

  // Los avisos de la lista (vista por el administrador) que son de este equipo.
  async function enLista(equipoId: number): Promise<AvisoDeLista[]> {
    const r = await pedir('GET', '/api/avisos', cookies.administrador);
    assert.equal(r.estado, 200);
    return (r.cuerpo?.avisos ?? []).filter((a) => a.equipo.id === equipoId);
  }

  // Cuántos avisos tiene guardados un equipo (resueltos o no), sin pasar por la lista.
  async function guardados(columna: 'prestamo_id' | 'equipo_id', id: number): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from aviso where ${columna} = $1 and resuelto_en is null`,
      [id],
    );
    return rows[0].n;
  }

  describe('permisos por rol', () => {
    test('sin sesión todas las rutas responden 401', async () => {
      assert.equal((await pedir('GET', '/api/avisos')).estado, 401);
      assert.equal((await pedir('POST', '/api/avisos/revision')).estado, 401);
    });

    test('el usuario no ve los avisos: 403', async () => {
      assert.equal((await pedir('GET', '/api/avisos', cookies.usuario)).estado, 403);
      assert.equal((await pedir('POST', '/api/avisos/revision', cookies.usuario)).estado, 403);
    });

    test('el encargado los ve (200) pero no ejecuta la revisión (403)', async () => {
      assert.equal((await pedir('GET', '/api/avisos', cookies.encargado)).estado, 200);
      assert.equal((await pedir('POST', '/api/avisos/revision', cookies.encargado)).estado, 403);
    });

    test('el administrador los ve y ejecuta la revisión', async () => {
      assert.equal((await pedir('GET', '/api/avisos', cookies.administrador)).estado, 200);
      assert.equal((await revisarAMano(cookies.administrador)).estado, 200);
    });
  });

  describe('la lista', () => {
    test('un préstamo vencido sale con su equipo, la persona y los días de retraso', async () => {
      const { equipoId, prestamoId } = await datos.prestamoVencido(3);
      await correr();

      const [aviso] = await enLista(equipoId);

      assert.equal(aviso.tipo, 'prestamo_vencido');
      assert.equal(aviso.fechaReferencia, await datos.dia(-3));
      assert.equal(aviso.diasDeRetraso, 3);
      assert.equal(aviso.equipo.tipo, TIPO_DE_PRUEBA);
      assert.equal(typeof aviso.equipo.numero, 'number');
      assert.equal(aviso.prestamo?.id, prestamoId);
      assert.match(aviso.prestamo?.persona ?? '', new RegExp(PREFIJO_PERSONA));
    });

    test('un mantenimiento pendiente sale sin préstamo y con sus días de retraso', async () => {
      const equipoId = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
      await correr();

      const [aviso] = await enLista(equipoId);

      assert.equal(aviso.tipo, 'mantenimiento_pendiente');
      assert.equal(aviso.fechaReferencia, await datos.dia(-2));
      assert.equal(aviso.diasDeRetraso, 2);
      assert.equal(aviso.prestamo, null);
    });

    test('el más atrasado va primero', async () => {
      const viejo = await datos.prestamoVencido(9);
      const reciente = await datos.prestamoVencido(3);
      await correr();

      const r = await pedir('GET', '/api/avisos', cookies.encargado);
      const orden = (r.cuerpo?.avisos ?? []).map((a) => a.equipo.id);

      assert.ok(orden.indexOf(viejo.equipoId) >= 0);
      assert.ok(orden.indexOf(viejo.equipoId) < orden.indexOf(reciente.equipoId));
    });

    test('el total es la cantidad de avisos y viaja la última revisión', async () => {
      await datos.prestamoVencido();
      await correr();

      const { cuerpo } = await pedir('GET', '/api/avisos', cookies.encargado);

      assert.equal(cuerpo?.total, cuerpo?.avisos?.length);
      // Otra prueba puede haber hecho una corrida después: solo se mira su forma.
      assert.ok(cuerpo?.ultimaRevision);
      assert.ok(['en_curso', 'correcta', 'fallida'].includes(cuerpo.ultimaRevision.estado));
      assert.ok(!Number.isNaN(Date.parse(cuerpo.ultimaRevision.iniciadoEn)));
      assert.equal(typeof cuerpo.ultimaRevision.avisosCreados, 'number');
    });

    // Los avisos siguen guardados (resuelto_en vacío, eso es del #15) pero el problema ya no es
    // real: la lista no los muestra.
    test('un préstamo devuelto deja de aparecer', async () => {
      const { equipoId, prestamoId } = await datos.prestamoVencido();
      await correr();
      assert.equal((await enLista(equipoId)).length, 1);

      await pool.query(
        `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = $3
          where id = $1`,
        [prestamoId, await datos.dia(-1), usuarioId],
      );

      assert.equal((await enLista(equipoId)).length, 0);
      assert.equal(await guardados('prestamo_id', prestamoId), 1);
    });

    test('un préstamo cuya fecha prevista se corrigió a futuro deja de aparecer', async () => {
      const { equipoId, prestamoId } = await datos.prestamoVencido();
      await correr();

      await pool.query(`update prestamo set fecha_prevista = $2::date where id = $1`, [
        prestamoId,
        await datos.dia(5),
      ]);

      assert.equal((await enLista(equipoId)).length, 0);
      assert.equal(await guardados('prestamo_id', prestamoId), 1);
    });

    test('un mantenimiento que se movió al futuro deja de aparecer', async () => {
      const equipoId = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
      await correr();
      assert.equal((await enLista(equipoId)).length, 1);

      await pool.query(`update equipo set proximo_mantenimiento = $2::date where id = $1`, [
        equipoId,
        await datos.dia(30),
      ]);

      assert.equal((await enLista(equipoId)).length, 0);
      assert.equal(await guardados('equipo_id', equipoId), 1);
    });

    test('un equipo que pasó a mantenimiento o a baja deja de aparecer', async () => {
      const enServicio = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
      const deBaja = await datos.nuevoEquipo({ proximo: await datos.dia(-2) });
      await correr();

      await pool.query(`update equipo set estado = $2 where id = $1`, [
        enServicio,
        EstadoEquipo.EN_MANTENIMIENTO,
      ]);
      await pool.query(`update equipo set estado = $2, dado_de_baja_en = now() where id = $1`, [
        deBaja,
        EstadoEquipo.DE_BAJA,
      ]);

      assert.equal((await enLista(enServicio)).length, 0);
      assert.equal((await enLista(deBaja)).length, 0);
    });
  });

  describe('cuando la última revisión falló', () => {
    const TEXTO_DEL_ERROR = 'relation "tabla_secreta" does not exist (prueba)';

    // Una corrida fallida que es la más reciente (una hora en el futuro) mientras dura la
    // comprobación; se borra siempre al terminar.
    async function conCorridaFallida(comprobar: () => Promise<void>) {
      const { rows } = await pool.query<{ id: number }>(
        `insert into ejecucion_revision (estado, iniciado_en, finalizado_en, error)
         values ('fallida', now() + interval '1 hour', now() + interval '1 hour', $1)
         returning id`,
        [TEXTO_DEL_ERROR],
      );
      try {
        await comprobar();
      } finally {
        await pool.query('delete from ejecucion_revision where id = $1', [rows[0].id]);
      }
    }

    test('el administrador recibe el error completo', async () => {
      await conCorridaFallida(async () => {
        const { cuerpo } = await pedir('GET', '/api/avisos', cookies.administrador);

        assert.equal(cuerpo?.ultimaRevision?.estado, 'fallida');
        assert.equal(cuerpo?.ultimaRevision?.error, TEXTO_DEL_ERROR);
      });
    });

    test('el encargado sabe que falló, pero no recibe el texto del error en ninguna parte', async () => {
      await conCorridaFallida(async () => {
        const { cuerpo } = await pedir('GET', '/api/avisos', cookies.encargado);

        assert.equal(cuerpo?.ultimaRevision?.estado, 'fallida');
        assert.equal(cuerpo?.ultimaRevision?.error, null);
        assert.ok(!JSON.stringify(cuerpo).includes('tabla_secreta'));
      });
    });

    test('una corrida correcta no trae error, ni para el administrador', async () => {
      await correr();
      const { cuerpo } = await pedir('GET', '/api/avisos', cookies.administrador);
      // Otra prueba puede haber hecho después una corrida fallida: solo se mira que, si es
      // correcta, no traiga error.
      if (cuerpo?.ultimaRevision?.estado === 'correcta') {
        assert.equal(cuerpo.ultimaRevision.error, null);
      }
    });
  });

  describe('la zona horaria', () => {
    test('viaja la de la configuración, para los dos roles', async () => {
      for (const rol of ['administrador', 'encargado'] as const) {
        const { cuerpo } = await pedir('GET', '/api/avisos', cookies[rol]);
        assert.equal(cuerpo?.zonaHoraria, 'America/Guatemala', rol);
      }
    });
  });

  describe('revisar a mano', () => {
    test('el administrador la ejecuta y repetirla no duplica', async () => {
      const { equipoId, prestamoId } = await datos.prestamoVencido();

      const primera = await revisarAMano(cookies.administrador);
      const segunda = await revisarAMano(cookies.administrador);

      assert.equal(primera.estado, 200);
      const { id, prestamosVencidos, mantenimientosPendientes, avisosCreados } =
        primera.cuerpo?.ejecucion ?? {};
      assert.equal(typeof id, 'number');
      assert.equal(typeof prestamosVencidos, 'number');
      assert.equal(typeof mantenimientosPendientes, 'number');
      assert.equal(typeof avisosCreados, 'number');
      assert.equal(segunda.estado, 200);
      assert.equal(await guardados('prestamo_id', prestamoId), 1);
      assert.equal((await enLista(equipoId)).length, 1);
    });
  });
});
