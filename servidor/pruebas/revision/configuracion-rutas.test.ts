import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { crearUsuarioDePrueba } from '../ayudas.ts';
import { servir } from '../ayudasHttp.ts';
import type { Cliente } from '../ayudasHttp.ts';
import { crearEsquemaAislado } from '../esquemaAislado.ts';
import type { EsquemaAislado } from '../esquemaAislado.ts';
import { tocaRevisar } from '../../src/revision/reloj.ts';
import { validarConfiguracion, zonaIana } from '../../src/revision/validacion.ts';

// La configuración de la revisión es UNA fila que comparten el reloj y las demás pruebas (calculan
// «hoy» con su zona): se prueba en un esquema propio para no moverles la fecha.

interface Configuracion {
  configuracion: { hora: string; zonaHoraria: string; actualizadoEn: string };
  error?: string;
}
interface Pagina {
  ejecuciones: {
    id: number;
    iniciadoEn: string;
    estado: string;
    avisosCreados: number;
    error: string | null;
  }[];
  total: number;
  pagina: number;
  paginas: number;
  error?: string;
}

describe('zonaIana y validarConfiguracion', () => {
  test('acepta nombres IANA y los devuelve como se escribieron (la base fija la ortografía)', () => {
    assert.equal(zonaIana('America/Guatemala'), 'America/Guatemala');
    assert.equal(zonaIana('america/guatemala'), 'america/guatemala');
    assert.equal(zonaIana('UTC'), 'UTC');
    // Intl los conoce, pero su nombre «resuelto» es el viejo (Asia/Calcutta): no se usa.
    assert.equal(zonaIana('Asia/Kolkata'), 'Asia/Kolkata');
    assert.equal(zonaIana('America/Argentina/Buenos_Aires'), 'America/Argentina/Buenos_Aires');
  });

  test('rechaza lo que no es una zona IANA, incluidos los desfases que PostgreSQL lee al revés', () => {
    for (const zona of ['', 'Marte/Fobos', '+05:00', 'GMT+5', 'Guatemala', 'America/', '../etc']) {
      assert.equal(zonaIana(zona), null, zona);
    }
  });

  test('la hora es HH:MM de 00:00 a 23:59', () => {
    const ok = (hora: string) => 'datos' in validarConfiguracion({ hora, zonaHoraria: 'UTC' });
    for (const hora of ['00:00', '06:00', '23:59']) assert.equal(ok(hora), true, hora);
    for (const hora of ['24:00', '6:00', '06:60', '06:00:00', '', '0600', 'ab:cd']) {
      assert.equal(ok(hora), false, hora);
    }
    assert.equal('error' in validarConfiguracion({ zonaHoraria: 'UTC' }), true);
    assert.equal('error' in validarConfiguracion({ hora: '06:00' }), true);
    assert.equal('error' in validarConfiguracion({ hora: 6, zonaHoraria: 'UTC' }), true);
  });
});

describe('configuración y ejecuciones de la revisión', () => {
  let aislado: EsquemaAislado;
  let api: Cliente;
  let admin: { id: number; cookie: string };
  const cookies = {} as Record<'encargado' | 'usuario', string>;

  before(async () => {
    aislado = await crearEsquemaAislado();
    api = await servir(aislado.pool);
    const a = await crearUsuarioDePrueba(aislado.pool, 'revision', { rol: 'administrador' });
    admin = { id: a.id, cookie: await api.entrar(a.email, a.password) };
    for (const rol of ['encargado', 'usuario'] as const) {
      const c = await crearUsuarioDePrueba(aislado.pool, 'revision', { rol });
      cookies[rol] = await api.entrar(c.email, c.password);
    }
  });
  after(async () => {
    api.cerrar();
    await aislado.borrar();
  });

  const auditoria = async () =>
    (
      await aislado.pool.query<{ usuario_id: number; datos: Record<string, unknown> }>(
        `select usuario_id, datos from auditoria where accion = 'cambiar_revision' order by id`,
      )
    ).rows;

  describe('permisos', () => {
    test('sin sesión 401; encargado y usuario 403, en las tres rutas', async () => {
      const rutas: [string, string][] = [
        ['GET', '/api/configuracion/revision'],
        ['PUT', '/api/configuracion/revision'],
        ['GET', '/api/revision/ejecuciones'],
      ];
      for (const [metodo, ruta] of rutas) {
        const cuerpo = metodo === 'PUT' ? { hora: '07:00', zonaHoraria: 'UTC' } : undefined;
        assert.equal((await api.pedir(metodo, ruta, { cuerpo })).estado, 401, `${metodo} ${ruta}`);
        for (const rol of ['encargado', 'usuario'] as const) {
          const r = await api.pedir(metodo, ruta, { cookie: cookies[rol], cuerpo });
          assert.equal(r.estado, 403, `${rol} ${metodo} ${ruta}`);
        }
      }
      const { rows } = await aislado.pool.query(
        `select to_char(hora_revision, 'HH24:MI') as hora from configuracion`,
      );
      assert.equal(rows[0].hora, '06:00');
    });
  });

  describe('GET y PUT /api/configuracion/revision', () => {
    test('empieza con la hora y la zona de siempre', async () => {
      const r = await api.pedir<Configuracion>('GET', '/api/configuracion/revision', {
        cookie: admin.cookie,
      });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo.configuracion.hora, '06:00');
      assert.equal(r.cuerpo.configuracion.zonaHoraria, 'America/Guatemala');
      assert.match(r.cuerpo.configuracion.actualizadoEn, /Z$/);
    });

    test('guardar cambia la hora y la zona, deja el rastro con lo de antes y lo de después', async () => {
      const antes = (await auditoria()).length;
      const r = await api.pedir<Configuracion>('PUT', '/api/configuracion/revision', {
        cookie: admin.cookie,
        cuerpo: { hora: '07:30', zonaHoraria: 'america/mexico_city' },
      });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo.configuracion.hora, '07:30');
      assert.equal(r.cuerpo.configuracion.zonaHoraria, 'America/Mexico_City');

      const leida = await api.pedir<Configuracion>('GET', '/api/configuracion/revision', {
        cookie: admin.cookie,
      });
      assert.equal(leida.cuerpo.configuracion.hora, '07:30');

      const rastro = await auditoria();
      assert.equal(rastro.length, antes + 1);
      const ultimo = rastro[rastro.length - 1];
      assert.equal(ultimo.usuario_id, admin.id);
      assert.deepEqual(ultimo.datos, {
        antes: { hora: '06:00', zona: 'America/Guatemala' },
        despues: { hora: '07:30', zona: 'America/Mexico_City' },
      });
    });

    test('las zonas cuyo nombre viejo difiere se guardan con el nombre de la base y se leen igual', async () => {
      const zonas = [
        ['Asia/Kolkata', 'Asia/Kolkata'],
        ['asia/kolkata', 'Asia/Kolkata'],
        ['America/Argentina/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
        ['Europe/Kyiv', 'Europe/Kyiv'],
      ];
      for (const [escrita, guardada] of zonas) {
        const r = await api.pedir<Configuracion>('PUT', '/api/configuracion/revision', {
          cookie: admin.cookie,
          cuerpo: { hora: '09:15', zonaHoraria: escrita },
        });
        assert.equal(r.estado, 200, `${escrita}: ${JSON.stringify(r.cuerpo)}`);
        assert.equal(r.cuerpo.configuracion.zonaHoraria, guardada, escrita);
        const leida = await api.pedir<Configuracion>('GET', '/api/configuracion/revision', {
          cookie: admin.cookie,
        });
        assert.equal(leida.cuerpo.configuracion.zonaHoraria, guardada, escrita);
      }
    });

    test('guardar lo mismo que ya hay responde 200 y no deja rastro', async () => {
      const cuerpo = { hora: '08:00', zonaHoraria: 'UTC' };
      await api.pedir('PUT', '/api/configuracion/revision', { cookie: admin.cookie, cuerpo });
      const antes = (await auditoria()).length;
      const r = await api.pedir('PUT', '/api/configuracion/revision', {
        cookie: admin.cookie,
        cuerpo,
      });
      assert.equal(r.estado, 200);
      assert.equal((await auditoria()).length, antes);
    });

    test('datos inválidos: 400 y nada cambia', async () => {
      const antes = await api.pedir<Configuracion>('GET', '/api/configuracion/revision', {
        cookie: admin.cookie,
      });
      const casos: unknown[] = [
        {},
        { hora: '25:00', zonaHoraria: 'UTC' },
        { hora: '6:00', zonaHoraria: 'UTC' },
        { hora: '06:00:00', zonaHoraria: 'UTC' },
        { hora: '06:00' },
        { hora: '06:00', zonaHoraria: 'Marte/Fobos' },
        { hora: '06:00', zonaHoraria: '+05:00' },
        { hora: '06:00', zonaHoraria: 'America/' + 'x'.repeat(60) },
        { hora: 600, zonaHoraria: 'UTC' },
        [],
        'texto',
      ];
      for (const cuerpo of casos) {
        const r = await api.pedir<{ error: string }>('PUT', '/api/configuracion/revision', {
          cookie: admin.cookie,
          cuerpo,
        });
        assert.equal(r.estado, 400, JSON.stringify(cuerpo));
        assert.equal(typeof r.cuerpo.error, 'string');
      }
      const despues = await api.pedir<Configuracion>('GET', '/api/configuracion/revision', {
        cookie: admin.cookie,
      });
      assert.deepEqual(despues.cuerpo, antes.cuerpo);
    });

    test('el reloj lee el cambio sin reiniciar nada', async () => {
      const dia = new Date('2026-12-15T10:00:00Z');
      await api.pedir('PUT', '/api/configuracion/revision', {
        cookie: admin.cookie,
        cuerpo: { hora: '00:00', zonaHoraria: 'UTC' },
      });
      assert.equal(await tocaRevisar(aislado.pool, dia), true);
      await api.pedir('PUT', '/api/configuracion/revision', {
        cookie: admin.cookie,
        cuerpo: { hora: '23:59', zonaHoraria: 'UTC' },
      });
      assert.equal(await tocaRevisar(aislado.pool, dia), false);
    });

    test('dos guardados a la vez: el «antes» de cada rastro es el «después» del anterior', async () => {
      await api.pedir('PUT', '/api/configuracion/revision', {
        cookie: admin.cookie,
        cuerpo: { hora: '05:00', zonaHoraria: 'UTC' },
      });
      const desde = (await auditoria()).length;
      const respuestas = await Promise.all(
        ['09:00', '10:00', '11:00', '12:00'].map((hora) =>
          api.pedir('PUT', '/api/configuracion/revision', {
            cookie: admin.cookie,
            cuerpo: { hora, zonaHoraria: 'UTC' },
          }),
        ),
      );
      assert.ok(respuestas.every((r) => r.estado === 200));
      const nuevos = (await auditoria()).slice(desde);
      assert.equal(nuevos.length, 4);
      const hora = (valor: unknown) => (valor as { hora: string }).hora;
      assert.equal(hora(nuevos[0].datos.antes), '05:00');
      for (let i = 1; i < nuevos.length; i++) {
        assert.equal(hora(nuevos[i].datos.antes), hora(nuevos[i - 1].datos.despues));
      }
    });
  });

  describe('GET /api/revision/ejecuciones', () => {
    before(async () => {
      // 25 corridas: 24 correctas y la más antigua fallida.
      await aislado.pool.query(
        `insert into ejecucion_revision (iniciado_en, finalizado_en, estado, avisos_creados, error)
         select t, t + interval '2 seconds',
                case when n = 1 then 'fallida' else 'correcta' end, n % 3,
                case when n = 1 then 'La base no respondió' end
           from generate_series(1, 25) n,
                lateral (select timestamptz '2026-11-01 12:00+00' + n * interval '1 day' as t) x`,
      );
    });

    test('trae la primera página, de la más reciente a la más antigua', async () => {
      const r = await api.pedir<Pagina>('GET', '/api/revision/ejecuciones', {
        cookie: admin.cookie,
      });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo.total, 25);
      assert.equal(r.cuerpo.paginas, 3);
      assert.equal(r.cuerpo.pagina, 1);
      assert.equal(r.cuerpo.ejecuciones.length, 10);
      const fechas = r.cuerpo.ejecuciones.map((e) => e.iniciadoEn);
      assert.deepEqual(fechas, [...fechas].sort().reverse());
      assert.match(fechas[0], /Z$/);
    });

    test('la última página trae el resto, con el error de la corrida fallida', async () => {
      const r = await api.pedir<Pagina>('GET', '/api/revision/ejecuciones?pagina=3', {
        cookie: admin.cookie,
      });
      assert.equal(r.cuerpo.ejecuciones.length, 5);
      const ultima = r.cuerpo.ejecuciones[4];
      assert.equal(ultima.estado, 'fallida');
      assert.equal(ultima.error, 'La base no respondió');
    });

    test('una página que no existe devuelve la última; una mal escrita, 400', async () => {
      const lejos = await api.pedir<Pagina>('GET', '/api/revision/ejecuciones?pagina=999', {
        cookie: admin.cookie,
      });
      assert.equal(lejos.cuerpo.pagina, 3);
      for (const pagina of ['0', '-1', 'abc', '1.5', '']) {
        const r = await api.pedir('GET', `/api/revision/ejecuciones?pagina=${pagina}`, {
          cookie: admin.cookie,
        });
        assert.equal(r.estado, 400, pagina);
      }
    });
  });
});
