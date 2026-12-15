import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import {
  borrarUsuariosDePrueba,
  crearUsuarioDePrueba,
  asertarEstado,
  fijarEstado,
  TIPO_DE_PRUEBA,
} from '../ayudas.ts';

const ETIQUETA = 'equipos';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
// Los equipos de prueba llevan este prefijo en el número de serie para poder borrarlos.
const PREFIJO_SERIE = 'prueba-equipos-';

interface CuerpoEquipo {
  equipo?: {
    id: number;
    tipo: string;
    numero: number;
    numeroSerie: string | null;
    estado: EstadoEquipo;
    ultimoMantenimiento: string | null;
    proximoMantenimiento: string | null;
    frecuenciaMantenimientoMeses: number | null;
    dadoDeBajaEn: string | null;
    prestamos: number;
    tieneHistorial: boolean;
    con: string | null;
  };
  equipos?: {
    id: number;
    tipo: string;
    estado: EstadoEquipo;
    prestamos: number;
    con: string | null;
  }[];
  tipos?: string[];
  error?: string;
  codigo?: string;
}

describe('/api/equipos (inventario) con la base de datos real', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  const cookies = {} as Record<Rol, string>;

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
      cookies[rol] = await iniciarSesion(cuenta.email, cuenta.password);
    }
  });

  after(async () => {
    servidor.close();
    await borrarEquiposDePrueba();
    await pool.query(`delete from persona where nombre like 'Persona prueba equipos %'`);
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

  async function borrarEquiposDePrueba() {
    const ids = `select id from equipo where numero_serie like '${PREFIJO_SERIE}%'`;
    await pool.query(`delete from prestamo where equipo_id in (${ids})`);
    await pool.query(`delete from mantenimiento where equipo_id in (${ids})`);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
  }

  async function iniciarSesion(email: string, password: string): Promise<string> {
    const r = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.getSetCookie()[0] ?? '').split(';')[0];
  }

  async function pedir(metodo: string, ruta: string, cookie?: string, json?: unknown) {
    const headers: Record<string, string> = {};
    if (json !== undefined) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = cookie;
    const r = await fetch(`${url}${ruta}`, {
      method: metodo,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: (texto ? JSON.parse(texto) : null) as CuerpoEquipo | null };
  }

  const serieNueva = () => `${PREFIJO_SERIE}${randomUUID().slice(0, 8)}`;

  // Crea un equipo como administrador y devuelve su id.
  async function crear(datos: Record<string, unknown> = {}): Promise<number> {
    const r = await pedir('POST', '/api/equipos', cookies.administrador, {
      tipo: TIPO_DE_PRUEBA,
      numeroSerie: serieNueva(),
      ...datos,
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    return r.cuerpo?.equipo?.id as number;
  }

  // Un equipo con préstamo: cerrado (historial) o abierto (y el equipo pasa a "prestado").
  // Devuelve el nombre de la persona que lo recibió.
  async function prestar(equipoId: number, abierto: boolean): Promise<string> {
    const nombre = `Persona prueba equipos ${randomUUID().slice(0, 8)}`;
    const persona = await pool.query<{ id: number }>(
      `insert into persona (nombre) values ($1) returning id`,
      [nombre],
    );
    const admin = await pool.query<{ id: number }>(
      `select id from usuario where email like $1 limit 1`,
      [`prueba-${ETIQUETA}-%@relevo.test`],
    );
    await pool.query(
      `insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista,
                             fecha_devolucion, devolucion_registrada_por)
       values ($1, $2, $3::int, current_date - 5, current_date + 7,
               case when $4::boolean then null else current_date end,
               case when $4::boolean then null else $3::int end)`,
      [equipoId, persona.rows[0].id, admin.rows[0].id, abierto],
    );
    if (abierto) await fijarEstado(pool, equipoId, EstadoEquipo.PRESTADO);
    return nombre;
  }

  describe('permisos por rol', () => {
    test('sin sesión todas las rutas responden 401', async () => {
      for (const [metodo, ruta] of [
        ['GET', '/api/equipos'],
        ['GET', '/api/equipos/tipos'],
        ['GET', '/api/equipos/1'],
        ['POST', '/api/equipos'],
        ['PATCH', '/api/equipos/1'],
        ['DELETE', '/api/equipos/1'],
        ['POST', '/api/equipos/1/baja'],
        ['POST', '/api/equipos/1/mantenimiento/envio'],
        ['POST', '/api/equipos/1/mantenimiento'],
      ] as const) {
        const r = await pedir(metodo, ruta, undefined, metodo === 'GET' ? undefined : {});
        assert.equal(r.estado, 401, `${metodo} ${ruta}`);
      }
    });

    test('el usuario no puede ni consultar el inventario: 403', async () => {
      for (const ruta of ['/api/equipos', '/api/equipos/tipos', '/api/equipos/1']) {
        assert.equal((await pedir('GET', ruta, cookies.usuario)).estado, 403, ruta);
      }
    });

    test('el encargado consulta (200) pero no cambia el inventario (403)', async () => {
      const id = await crear();
      assert.equal((await pedir('GET', '/api/equipos', cookies.encargado)).estado, 200);
      assert.equal((await pedir('GET', `/api/equipos/${id}`, cookies.encargado)).estado, 200);
      assert.equal((await pedir('GET', '/api/equipos/tipos', cookies.encargado)).estado, 200);

      const nuevo = { tipo: TIPO_DE_PRUEBA, numeroSerie: serieNueva() };
      assert.equal((await pedir('POST', '/api/equipos', cookies.encargado, nuevo)).estado, 403);
      assert.equal(
        (await pedir('PATCH', `/api/equipos/${id}`, cookies.encargado, { numero: 9 })).estado,
        403,
      );
      assert.equal((await pedir('DELETE', `/api/equipos/${id}`, cookies.encargado)).estado, 403);
      assert.equal(
        (await pedir('POST', `/api/equipos/${id}/baja`, cookies.encargado, { motivo: 'x' })).estado,
        403,
      );

      // Nada de eso cambió el equipo.
      const { rows } = await pool.query(`select estado from equipo where id = $1`, [id]);
      asertarEstado(rows[0].estado, EstadoEquipo.DISPONIBLE);
    });

    test('un administrador con contraseña temporal pendiente recibe 403', async () => {
      const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, {
        rol: 'administrador',
        debeCambiarPassword: true,
      });
      const cookie = await iniciarSesion(cuenta.email, cuenta.password);
      const r = await pedir('GET', '/api/equipos', cookie);
      assert.equal(r.estado, 403);
      assert.equal(r.cuerpo?.codigo, 'CAMBIAR_PASSWORD');
    });
  });

  describe('consultar', () => {
    test('"con" es quien tiene el equipo: solo con un préstamo abierto', async () => {
      const prestado = await crear();
      const nombre = await prestar(prestado, true);
      const devuelto = await crear();
      await prestar(devuelto, false);
      const libre = await crear();
      const con = async (id: number) =>
        (await pedir('GET', `/api/equipos/${id}`, cookies.encargado)).cuerpo?.equipo?.con;
      assert.equal(await con(prestado), nombre);
      assert.equal(await con(devuelto), null);
      assert.equal(await con(libre), null);
      const lista = await pedir('GET', '/api/equipos', cookies.administrador);
      assert.equal(lista.cuerpo?.equipos?.find((e) => e.id === prestado)?.con, nombre);
    });

    test('los tipos son los del catálogo', async () => {
      const r = await pedir('GET', '/api/equipos/tipos', cookies.administrador);
      assert.equal(r.estado, 200);
      for (const tipo of ['laptop', 'monitor', 'cable']) assert.ok(r.cuerpo?.tipos?.includes(tipo));
    });

    test('cada equipo trae su número de préstamos y si tiene historial', async () => {
      const sinHistorial = await crear();
      const conPrestamos = await crear();
      await prestar(conPrestamos, false);
      await prestar(conPrestamos, false);
      const conMantenimiento = await crear();
      const admin = await pool.query<{ id: number }>(
        `select id from usuario where email like $1 limit 1`,
        [`prueba-${ETIQUETA}-%@relevo.test`],
      );
      await pool.query(
        `insert into mantenimiento (equipo_id, registrado_por, fecha, descripcion)
         values ($1, $2, current_date, 'Limpieza')`,
        [conMantenimiento, admin.rows[0].id],
      );

      const leer = async (id: number) =>
        (await pedir('GET', `/api/equipos/${id}`, cookies.encargado)).cuerpo?.equipo;
      assert.deepEqual(
        [(await leer(sinHistorial))?.prestamos, (await leer(sinHistorial))?.tieneHistorial],
        [0, false],
      );
      assert.deepEqual(
        [(await leer(conPrestamos))?.prestamos, (await leer(conPrestamos))?.tieneHistorial],
        [2, true],
      );
      // Un mantenimiento también es historial, aunque nunca se haya prestado.
      assert.deepEqual(
        [(await leer(conMantenimiento))?.prestamos, (await leer(conMantenimiento))?.tieneHistorial],
        [0, true],
      );

      // La lista trae los mismos datos.
      const lista = await pedir('GET', '/api/equipos', cookies.administrador);
      assert.equal(lista.cuerpo?.equipos?.find((e) => e.id === conPrestamos)?.prestamos, 2);
    });

    test('la lista filtra por tipo y por estado, y rechaza filtros inválidos', async () => {
      const laptop = await crear({ tipo: TIPO_DE_PRUEBA });
      const monitor = await crear({ tipo: 'monitor' });

      const porTipo = await pedir('GET', '/api/equipos?tipo=monitor', cookies.administrador);
      assert.ok(porTipo.cuerpo?.equipos?.some((e) => e.id === monitor));
      assert.ok(!porTipo.cuerpo?.equipos?.some((e) => e.id === laptop));

      const porEstado = await pedir('GET', '/api/equipos?estado=de_baja', cookies.administrador);
      assert.ok(porEstado.cuerpo?.equipos?.every((e) => e.estado === EstadoEquipo.DE_BAJA));

      assert.equal(
        (await pedir('GET', '/api/equipos?estado=roto', cookies.administrador)).estado,
        400,
      );
    });

    test('un equipo que no existe, o un id que no es número, da 404', async () => {
      for (const id of ['999999999', '0', 'abc', '99999999999999']) {
        assert.equal(
          (await pedir('GET', `/api/equipos/${id}`, cookies.administrador)).estado,
          404,
          id,
        );
      }
    });
  });

  describe('crear', () => {
    test('crea con todos los datos y devuelve las fechas como texto AAAA-MM-DD', async () => {
      const serie = serieNueva();
      const r = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: TIPO_DE_PRUEBA,
        numero: 9001,
        numeroSerie: serie,
        frecuenciaMantenimientoMeses: 6,
        ultimoMantenimiento: '2026-01-15',
        proximoMantenimiento: '2026-07-15',
      });
      assert.equal(r.estado, 201);
      assert.deepEqual(
        { ...r.cuerpo?.equipo, id: 0 },
        {
          id: 0,
          tipo: TIPO_DE_PRUEBA,
          numero: 9001,
          numeroSerie: serie,
          estado: EstadoEquipo.DISPONIBLE,
          ultimoMantenimiento: '2026-01-15',
          proximoMantenimiento: '2026-07-15',
          frecuenciaMantenimientoMeses: 6,
          dadoDeBajaEn: null,
          prestamos: 0,
          tieneHistorial: false,
          con: null,
        },
      );
    });

    test('sin número asigna el siguiente libre de su tipo', async () => {
      await crear({ tipo: 'cable', numero: 9100 });
      const r = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: 'cable',
        numeroSerie: serieNueva(),
      });
      assert.equal(r.estado, 201);
      assert.ok((r.cuerpo?.equipo?.numero as number) > 9100);
    });

    test('dos altas a la vez sin número reciben números distintos (se reintenta el choque)', async () => {
      await crear({ tipo: 'monitor', numero: 9_950_000 });
      const alta = () =>
        pedir('POST', '/api/equipos', cookies.administrador, {
          tipo: 'monitor',
          numeroSerie: serieNueva(),
        });
      const [a, b] = await Promise.all([alta(), alta()]);
      assert.equal(a.estado, 201, JSON.stringify(a.cuerpo));
      assert.equal(b.estado, 201, JSON.stringify(b.cuerpo));
      assert.notEqual(a.cuerpo?.equipo?.numero, b.cuerpo?.equipo?.numero);
    });

    test('el mismo número en el mismo tipo da 409; en otro tipo se permite', async () => {
      await crear({ tipo: TIPO_DE_PRUEBA, numero: 9200 });
      const repetido = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: TIPO_DE_PRUEBA,
        numero: 9200,
        numeroSerie: serieNueva(),
      });
      assert.equal(repetido.estado, 409);

      const otroTipo = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: 'monitor',
        numero: 9200,
        numeroSerie: serieNueva(),
      });
      assert.equal(otroTipo.estado, 201);
    });

    test('un número de serie repetido da 409', async () => {
      const serie = serieNueva();
      await crear({ numeroSerie: serie });
      const r = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: 'monitor',
        numeroSerie: serie,
      });
      assert.equal(r.estado, 409);
    });

    test('datos inválidos dan 400', async () => {
      const casos: Record<string, unknown> = {
        'sin tipo': { numero: 9300 },
        'tipo que no existe': { tipo: 'impresora' },
        'tipo de otro tipo de dato': { tipo: 5 },
        'número cero': { tipo: TIPO_DE_PRUEBA, numero: 0 },
        'número con decimales': { tipo: TIPO_DE_PRUEBA, numero: 1.5 },
        'número como texto': { tipo: TIPO_DE_PRUEBA, numero: '12' },
        'serie vacía': { tipo: TIPO_DE_PRUEBA, numeroSerie: '   ' },
        'serie demasiado larga': { tipo: TIPO_DE_PRUEBA, numeroSerie: 'x'.repeat(51) },
        'frecuencia cero': { tipo: TIPO_DE_PRUEBA, frecuenciaMantenimientoMeses: 0 },
        'fecha con formato malo': { tipo: TIPO_DE_PRUEBA, ultimoMantenimiento: '15/01/2026' },
        'fecha que no existe': { tipo: TIPO_DE_PRUEBA, ultimoMantenimiento: '2026-02-30' },
        'próximo antes del último': {
          tipo: TIPO_DE_PRUEBA,
          ultimoMantenimiento: '2026-05-01',
          proximoMantenimiento: '2026-04-01',
        },
      };
      for (const [nombre, datos] of Object.entries(casos)) {
        const r = await pedir('POST', '/api/equipos', cookies.administrador, datos);
        assert.equal(r.estado, 400, nombre);
      }
    });

    test('un cuerpo que no es un objeto da 400', async () => {
      assert.equal(
        (await pedir('POST', '/api/equipos', cookies.administrador, [1, 2])).estado,
        400,
      );
      assert.equal((await pedir('POST', '/api/equipos', cookies.administrador, null)).estado, 400);
    });

    test('el estado no se puede fijar desde fuera: nace disponible', async () => {
      const id = await crear({ estado: EstadoEquipo.DE_BAJA });
      const r = await pedir('GET', `/api/equipos/${id}`, cookies.administrador);
      asertarEstado(r.cuerpo?.equipo?.estado, EstadoEquipo.DISPONIBLE);
    });
  });

  describe('editar', () => {
    test('cambia solo los campos enviados y puede vaciar los opcionales con null', async () => {
      const serie = serieNueva();
      const id = await crear({ numeroSerie: serie, frecuenciaMantenimientoMeses: 12 });

      const r = await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, {
        frecuenciaMantenimientoMeses: null,
        proximoMantenimiento: '2027-01-01',
      });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo?.equipo?.frecuenciaMantenimientoMeses, null);
      assert.equal(r.cuerpo?.equipo?.proximoMantenimiento, '2027-01-01');
      assert.equal(r.cuerpo?.equipo?.numeroSerie, serie, 'lo que no se envió no cambia');
    });

    test('cambiar a un tipo que no está en el catálogo da 400 con ese motivo', async () => {
      const id = await crear();
      const r = await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, {
        tipo: 'impresora',
      });
      assert.equal(r.estado, 400);
      assert.equal(r.cuerpo?.error, 'El tipo de equipo no existe');
    });

    test('mover un equipo a un número ocupado da 409', async () => {
      await crear({ numero: 9400 });
      const id = await crear({ numero: 9401 });
      const r = await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, { numero: 9400 });
      assert.equal(r.estado, 409);
    });

    test('un cambio que deja las fechas incoherentes con las guardadas da 400', async () => {
      const id = await crear({
        ultimoMantenimiento: '2026-06-01',
        proximoMantenimiento: '2026-12-01',
      });
      const r = await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, {
        proximoMantenimiento: '2026-05-01',
      });
      assert.equal(r.estado, 400);
    });

    test('sin nada que cambiar da 400; un equipo inexistente, 404', async () => {
      const id = await crear();
      assert.equal(
        (await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, {})).estado,
        400,
      );
      assert.equal(
        (await pedir('PATCH', '/api/equipos/999999999', cookies.administrador, { numero: 1 }))
          .estado,
        404,
      );
    });

    test('un equipo de baja ya no se puede editar: 409', async () => {
      const id = await crear();
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, {
        motivo: 'Pantalla rota',
      });
      const r = await pedir('PATCH', `/api/equipos/${id}`, cookies.administrador, { numero: 9500 });
      assert.equal(r.estado, 409);
    });
  });

  describe('eliminar', () => {
    test('un equipo sin historial se elimina (204) y queda anotado en la auditoría', async () => {
      const id = await crear({ numero: 9600 });
      const r = await pedir('DELETE', `/api/equipos/${id}`, cookies.administrador);
      assert.equal(r.estado, 204);
      assert.equal((await pedir('GET', `/api/equipos/${id}`, cookies.administrador)).estado, 404);

      const { rows } = await pool.query(
        `select usuario_id, datos from auditoria where accion = 'eliminar_equipo' and registro_id = $1`,
        [id],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].datos.numero, 9600);
    });

    test('el número de un equipo eliminado vuelve a usarse (nunca tuvo historial)', async () => {
      // Con el 9 959 999 y el 9 960 000, se elimina el más alto: el siguiente vuelve a ser ese.
      await crear({ tipo: 'cable', numero: 9_959_999 });
      const id = await crear({ tipo: 'cable', numero: 9_960_000 });
      assert.equal(
        (await pedir('DELETE', `/api/equipos/${id}`, cookies.administrador)).estado,
        204,
      );
      const r = await pedir('POST', '/api/equipos', cookies.administrador, {
        tipo: 'cable',
        numeroSerie: serieNueva(),
      });
      assert.equal(r.estado, 201);
      assert.equal(r.cuerpo?.equipo?.numero, 9_960_000);
    });

    test('un equipo con historial NO se elimina: 409, sigue existiendo y no se anota nada', async () => {
      const id = await crear();
      await prestar(id, false);
      const r = await pedir('DELETE', `/api/equipos/${id}`, cookies.administrador);
      assert.equal(r.estado, 409);

      assert.equal((await pedir('GET', `/api/equipos/${id}`, cookies.administrador)).estado, 200);
      const { rows } = await pool.query(
        `select 1 from auditoria where accion = 'eliminar_equipo' and registro_id = $1`,
        [id],
      );
      assert.equal(rows.length, 0);
    });

    test('un equipo inexistente da 404', async () => {
      assert.equal(
        (await pedir('DELETE', '/api/equipos/999999999', cookies.administrador)).estado,
        404,
      );
    });
  });

  describe('dar de baja', () => {
    test('con motivo: queda de baja, con fecha, y la auditoría guarda quién y por qué', async () => {
      const id = await crear();
      await prestar(id, false);
      const r = await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, {
        motivo: '  Pantalla rota sin reparación  ',
      });
      assert.equal(r.estado, 200);
      asertarEstado(r.cuerpo?.equipo?.estado, EstadoEquipo.DE_BAJA);
      assert.ok(r.cuerpo?.equipo?.dadoDeBajaEn);

      const { rows } = await pool.query(
        `select a.motivo, u.email from auditoria a join usuario u on u.id = a.usuario_id
          where a.accion = 'baja_equipo' and a.registro_id = $1`,
        [id],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].motivo, 'Pantalla rota sin reparación');
      assert.match(rows[0].email, /^prueba-equipos-/);

      // El historial se conserva: el equipo y su préstamo siguen en la base.
      const historial = await pool.query(`select 1 from prestamo where equipo_id = $1`, [id]);
      assert.equal(historial.rows.length, 1);
    });

    test('sin motivo, o con motivo vacío, da 400 y el equipo no cambia', async () => {
      const id = await crear();
      for (const cuerpo of [{}, { motivo: '' }, { motivo: '   ' }, { motivo: 7 }]) {
        const r = await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, cuerpo);
        assert.equal(r.estado, 400, JSON.stringify(cuerpo));
      }
      const { rows } = await pool.query(`select estado from equipo where id = $1`, [id]);
      asertarEstado(rows[0].estado, EstadoEquipo.DISPONIBLE);
    });

    test('un equipo ya de baja da 409 y no duplica la auditoría', async () => {
      const id = await crear();
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, { motivo: 'Obsoleto' });
      const otra = await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, {
        motivo: 'Obsoleto',
      });
      assert.equal(otra.estado, 409);
      const { rows } = await pool.query(
        `select 1 from auditoria where accion = 'baja_equipo' and registro_id = $1`,
        [id],
      );
      assert.equal(rows.length, 1);
    });

    test('un equipo prestado no se da de baja (409): primero se devuelve', async () => {
      const id = await crear();
      await prestar(id, true);
      const r = await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, {
        motivo: 'Se perdió',
      });
      assert.equal(r.estado, 409);
      const { rows } = await pool.query(`select estado from equipo where id = $1`, [id]);
      asertarEstado(rows[0].estado, EstadoEquipo.PRESTADO);
    });

    test('un equipo inexistente da 404', async () => {
      const r = await pedir('POST', '/api/equipos/999999999/baja', cookies.administrador, {
        motivo: 'x',
      });
      assert.equal(r.estado, 404);
    });
  });

  describe('enviar a mantenimiento', () => {
    const enviar = (id: number | string, cookie?: string) =>
      pedir('POST', `/api/equipos/${id}/mantenimiento/envio`, cookie, {});
    const estadoDe = async (id: number) =>
      (await pool.query(`select estado from equipo where id = $1`, [id])).rows[0].estado as string;

    test('un equipo disponible pasa a en_mantenimiento y sus fechas no cambian', async () => {
      const id = await crear({
        ultimoMantenimiento: '2026-01-10',
        proximoMantenimiento: '2026-07-10',
      });
      const r = await enviar(id, cookies.administrador);
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      asertarEstado(r.cuerpo?.equipo?.estado, EstadoEquipo.EN_MANTENIMIENTO);
      assert.equal(r.cuerpo?.equipo?.ultimoMantenimiento, '2026-01-10');
      assert.equal(r.cuerpo?.equipo?.proximoMantenimiento, '2026-07-10');
      asertarEstado(await estadoDe(id), EstadoEquipo.EN_MANTENIMIENTO);
    });

    test('el encargado también puede; el usuario recibe 403 y sin sesión 401', async () => {
      const id = await crear();
      assert.equal((await enviar(id, cookies.usuario)).estado, 403);
      assert.equal((await enviar(id)).estado, 401);
      asertarEstado(await estadoDe(id), EstadoEquipo.DISPONIBLE);
      assert.equal((await enviar(id, cookies.encargado)).estado, 200);
      asertarEstado(await estadoDe(id), EstadoEquipo.EN_MANTENIMIENTO);
    });

    test('un equipo prestado da 409 y sigue prestado', async () => {
      const id = await crear();
      await prestar(id, true);
      const r = await enviar(id, cookies.administrador);
      assert.equal(r.estado, 409);
      assert.equal(
        r.cuerpo?.error,
        'El equipo tiene un préstamo abierto. Registra la devolución primero',
      );
      asertarEstado(await estadoDe(id), EstadoEquipo.PRESTADO);
    });

    test('un equipo de baja da 409', async () => {
      const id = await crear();
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, { motivo: 'Obsoleto' });
      const r = await enviar(id, cookies.administrador);
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.error, 'El equipo está de baja y ya no se puede cambiar');
      asertarEstado(await estadoDe(id), EstadoEquipo.DE_BAJA);
    });

    test('un equipo que ya está en mantenimiento da 409', async () => {
      const id = await crear();
      assert.equal((await enviar(id, cookies.administrador)).estado, 200);
      const otra = await enviar(id, cookies.administrador);
      assert.equal(otra.estado, 409);
      assert.equal(otra.cuerpo?.error, 'El equipo ya está en mantenimiento');
    });

    test('un equipo inexistente o un id inválido dan 404', async () => {
      assert.equal((await enviar(999999999, cookies.administrador)).estado, 404);
      assert.equal((await enviar('abc', cookies.administrador)).estado, 404);
    });

    test('dos envíos a la vez: uno da 200 y el otro 409', async () => {
      for (let ronda = 0; ronda < 5; ronda++) {
        const id = await crear();
        const resultados = await Promise.all([
          enviar(id, cookies.administrador),
          enviar(id, cookies.encargado),
        ]);
        assert.deepEqual(resultados.map((r) => r.estado).sort(), [200, 409]);
        asertarEstado(await estadoDe(id), EstadoEquipo.EN_MANTENIMIENTO);
      }
    });

    test('un equipo en mantenimiento no se puede prestar', async () => {
      const id = await crear();
      await enviar(id, cookies.administrador);
      const r = await pedir('POST', '/api/prestamos', cookies.encargado, {
        equipoId: id,
        persona: 'Persona prueba equipos mantenimiento',
        fechaSalida: new Date().toISOString().slice(0, 10),
        fechaPrevista: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
      });
      assert.equal(r.estado, 409);
      asertarEstado(await estadoDe(id), EstadoEquipo.EN_MANTENIMIENTO);
      await pool.query(
        `delete from persona where nombre like 'Persona prueba equipos mantenimiento'`,
      );
    });
  });

  describe('registrar mantenimiento', () => {
    const registrar = (id: number | string, cuerpo: unknown, cookie?: string) =>
      pedir('POST', `/api/equipos/${id}/mantenimiento`, cookie, cuerpo);
    const enviar = (id: number) =>
      pedir('POST', `/api/equipos/${id}/mantenimiento/envio`, cookies.administrador, {});
    const dia = (desdeHoy: number) =>
      new Date(Date.now() + desdeHoy * 864e5).toISOString().slice(0, 10);
    const fila = async (id: number) =>
      (
        await pool.query(
          `select estado, ultimo_mantenimiento::text as ultimo, proximo_mantenimiento::text as proximo
             from equipo where id = $1`,
          [id],
        )
      ).rows[0] as { estado: EstadoEquipo; ultimo: string | null; proximo: string | null };
    const historial = async (id: number) =>
      (
        await pool.query(
          `select m.fecha::text as fecha, m.descripcion, u.email
             from mantenimiento m join usuario u on u.id = m.registrado_por
            where m.equipo_id = $1 order by m.id`,
          [id],
        )
      ).rows as { fecha: string; descripcion: string; email: string }[];
    // Los equipos con mantenimiento no se pueden borrar a secas: se limpian aquí.
    after(async () => {
      await pool.query(
        `delete from mantenimiento where equipo_id in
           (select id from equipo where numero_serie like '${PREFIJO_SERIE}%')`,
      );
    });

    test('desde en_mantenimiento: queda disponible, mueve el último y calcula el próximo', async () => {
      const id = await crear({
        frecuenciaMantenimientoMeses: 6,
        ultimoMantenimiento: '2026-01-10',
        proximoMantenimiento: '2026-07-10',
      });
      await enviar(id);
      const r = await registrar(
        id,
        { fecha: '2026-03-31', descripcion: '  Limpieza y cambio de pasta térmica  ' },
        cookies.encargado,
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      asertarEstado(r.cuerpo?.equipo?.estado, EstadoEquipo.DISPONIBLE);
      assert.equal(r.cuerpo?.equipo?.ultimoMantenimiento, '2026-03-31');
      // 31 de marzo + 6 meses: septiembre no tiene 31, cae el 30.
      assert.equal(r.cuerpo?.equipo?.proximoMantenimiento, '2026-09-30');
      assert.deepEqual(await fila(id), {
        estado: EstadoEquipo.DISPONIBLE,
        ultimo: '2026-03-31',
        proximo: '2026-09-30',
      });
      const filas = await historial(id);
      assert.equal(filas.length, 1);
      assert.equal(filas[0].fecha, '2026-03-31');
      assert.equal(filas[0].descripcion, 'Limpieza y cambio de pasta térmica');
      assert.match(filas[0].email, /^prueba-equipos-/);
    });

    test('un equipo disponible también se puede atender (preventivo) y sigue disponible', async () => {
      const id = await crear({ frecuenciaMantenimientoMeses: 12 });
      const r = await registrar(
        id,
        { fecha: '2026-02-01', descripcion: 'Revisión' },
        cookies.administrador,
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      assert.deepEqual(await fila(id), {
        estado: EstadoEquipo.DISPONIBLE,
        ultimo: '2026-02-01',
        proximo: '2027-02-01',
      });
    });

    test('sin frecuencia: el próximo se conserva si sigue siendo posterior, y se vacía si no', async () => {
      const conservado = await crear({
        ultimoMantenimiento: '2026-01-10',
        proximoMantenimiento: '2026-07-10',
      });
      await registrar(
        conservado,
        { fecha: '2026-03-31', descripcion: 'Revisión' },
        cookies.encargado,
      );
      assert.deepEqual(await fila(conservado), {
        estado: EstadoEquipo.DISPONIBLE,
        ultimo: '2026-03-31',
        proximo: '2026-07-10',
      });

      const vaciado = await crear({
        ultimoMantenimiento: '2026-01-10',
        proximoMantenimiento: '2026-07-10',
      });
      await registrar(vaciado, { fecha: '2026-08-01', descripcion: 'Revisión' }, cookies.encargado);
      assert.deepEqual(await fila(vaciado), {
        estado: EstadoEquipo.DISPONIBLE,
        ultimo: '2026-08-01',
        proximo: null,
      });
    });

    test('un mantenimiento anterior al último queda en el historial y no mueve las fechas', async () => {
      const id = await crear({
        frecuenciaMantenimientoMeses: 6,
        ultimoMantenimiento: '2026-05-01',
        proximoMantenimiento: '2026-11-01',
      });
      const r = await registrar(
        id,
        { fecha: '2026-02-01', descripcion: 'Atrasado' },
        cookies.encargado,
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      assert.deepEqual(await fila(id), {
        estado: EstadoEquipo.DISPONIBLE,
        ultimo: '2026-05-01',
        proximo: '2026-11-01',
      });
      assert.equal((await historial(id)).length, 1);
    });

    test('hoy y mañana valen (la zona horaria de quien registra); más allá, no', async () => {
      const id = await crear();
      assert.equal(
        (await registrar(id, { fecha: dia(0), descripcion: 'Hoy' }, cookies.encargado)).estado,
        201,
      );
      assert.equal(
        (await registrar(id, { fecha: dia(1), descripcion: 'Mañana' }, cookies.encargado)).estado,
        201,
      );
      const lejos = await registrar(
        id,
        { fecha: dia(5), descripcion: 'Futuro' },
        cookies.encargado,
      );
      assert.equal(lejos.estado, 400);
      assert.equal(lejos.cuerpo?.error, 'La fecha del mantenimiento no puede ser futura');
      assert.equal((await historial(id)).length, 2);
    });

    test('datos inválidos dan 400 y no se guarda nada', async () => {
      const id = await crear({ ultimoMantenimiento: '2026-01-10' });
      await enviar(id);
      const casos: [unknown, string][] = [
        [{ descripcion: 'x' }, 'La fecha del mantenimiento debe ser AAAA-MM-DD'],
        [
          { fecha: '2026-02-30', descripcion: 'x' },
          'La fecha del mantenimiento debe ser AAAA-MM-DD',
        ],
        [
          { fecha: '31/03/2026', descripcion: 'x' },
          'La fecha del mantenimiento debe ser AAAA-MM-DD',
        ],
        [{ fecha: '2026-03-31' }, 'La descripción es obligatoria (máximo 500 caracteres)'],
        [
          { fecha: '2026-03-31', descripcion: '   ' },
          'La descripción es obligatoria (máximo 500 caracteres)',
        ],
        [
          { fecha: '2026-03-31', descripcion: 7 },
          'La descripción es obligatoria (máximo 500 caracteres)',
        ],
        [
          { fecha: '2026-03-31', descripcion: 'a'.repeat(501) },
          'La descripción es obligatoria (máximo 500 caracteres)',
        ],
      ];
      for (const [cuerpo, mensaje] of casos) {
        const r = await registrar(id, cuerpo, cookies.encargado);
        assert.equal(r.estado, 400, JSON.stringify(cuerpo));
        assert.equal(r.cuerpo?.error, mensaje, JSON.stringify(cuerpo));
      }
      assert.deepEqual(await fila(id), {
        estado: EstadoEquipo.EN_MANTENIMIENTO,
        ultimo: '2026-01-10',
        proximo: null,
      });
      assert.equal((await historial(id)).length, 0);
    });

    test('una descripción de 500 caracteres vale', async () => {
      const id = await crear();
      const r = await registrar(
        id,
        { fecha: '2026-03-31', descripcion: 'a'.repeat(500) },
        cookies.encargado,
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    });

    test('un equipo prestado da 409; uno de baja da 409; no cambian y no se anota nada', async () => {
      const prestado = await crear();
      await prestar(prestado, true);
      const a = await registrar(
        prestado,
        { fecha: '2026-03-31', descripcion: 'x' },
        cookies.encargado,
      );
      assert.equal(a.estado, 409);
      assert.equal(
        a.cuerpo?.error,
        'El equipo tiene un préstamo abierto. Registra la devolución primero',
      );
      asertarEstado((await fila(prestado)).estado, EstadoEquipo.PRESTADO);
      assert.equal((await historial(prestado)).length, 0);

      const deBaja = await crear();
      await pedir('POST', `/api/equipos/${deBaja}/baja`, cookies.administrador, {
        motivo: 'Obsoleto',
      });
      const b = await registrar(
        deBaja,
        { fecha: '2026-03-31', descripcion: 'x' },
        cookies.encargado,
      );
      assert.equal(b.estado, 409);
      assert.equal(b.cuerpo?.error, 'El equipo está de baja y ya no se puede cambiar');
      assert.equal((await historial(deBaja)).length, 0);
    });

    test('un equipo inexistente o un id inválido dan 404', async () => {
      const cuerpo = { fecha: '2026-03-31', descripcion: 'x' };
      assert.equal((await registrar(999999999, cuerpo, cookies.encargado)).estado, 404);
      assert.equal((await registrar('abc', cuerpo, cookies.encargado)).estado, 404);
    });

    test('permisos: el usuario recibe 403 y sin sesión 401; el encargado y el administrador pueden', async () => {
      const id = await crear();
      const cuerpo = { fecha: '2026-03-31', descripcion: 'x' };
      assert.equal((await registrar(id, cuerpo, cookies.usuario)).estado, 403);
      assert.equal((await registrar(id, cuerpo)).estado, 401);
      assert.equal((await historial(id)).length, 0);
      assert.equal((await registrar(id, cuerpo, cookies.encargado)).estado, 201);
      assert.equal((await registrar(id, cuerpo, cookies.administrador)).estado, 201);
    });

    test('dos registros a la vez: los dos valen y el equipo queda coherente', async () => {
      for (let ronda = 0; ronda < 5; ronda++) {
        const id = await crear({ frecuenciaMantenimientoMeses: 6 });
        await enviar(id);
        const resultados = await Promise.all([
          registrar(id, { fecha: '2026-03-01', descripcion: 'Primero' }, cookies.encargado),
          registrar(id, { fecha: '2026-04-01', descripcion: 'Segundo' }, cookies.administrador),
        ]);
        assert.deepEqual(
          resultados.map((r) => r.estado),
          [201, 201],
        );
        assert.equal((await historial(id)).length, 2);
        // Gane quien gane el bloqueo, el último es el más reciente y el próximo sale de él.
        assert.deepEqual(await fila(id), {
          estado: EstadoEquipo.DISPONIBLE,
          ultimo: '2026-04-01',
          proximo: '2026-10-01',
        });
      }
    });
  });

  describe('historial de mantenimiento', () => {
    interface Servicio {
      id: number;
      fecha: string;
      descripcion: string;
      registradoPor: string;
      creadoEn: string;
    }
    const leer = async (id: number | string, cookie?: string) => {
      const r = await pedir('GET', `/api/equipos/${id}/mantenimientos`, cookie);
      return {
        estado: r.estado,
        error: r.cuerpo?.error,
        servicios: (r.cuerpo as { mantenimientos?: Servicio[] } | null)?.mantenimientos,
      };
    };
    const anotar = (id: number, fecha: string, descripcion: string, cookie = cookies.encargado) =>
      pedir('POST', `/api/equipos/${id}/mantenimiento`, cookie, { fecha, descripcion });
    // Una cuenta de prueba con un nombre propio, ya con la sesión iniciada.
    async function cuentaConNombre(rol: Rol, nombre: string) {
      const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, { rol });
      await pool.query(`update usuario set nombre = $1 where id = $2`, [nombre, cuenta.id]);
      return { nombre, cookie: await iniciarSesion(cuenta.email, cuenta.password) };
    }

    test('sin sesión 401; el usuario 403; el encargado y el administrador 200', async () => {
      const id = await crear();
      assert.equal((await leer(id)).estado, 401);
      assert.equal((await leer(id, cookies.usuario)).estado, 403);
      assert.equal((await leer(id, cookies.encargado)).estado, 200);
      assert.equal((await leer(id, cookies.administrador)).estado, 200);
    });

    test('un equipo sin mantenimientos devuelve una lista vacía', async () => {
      const id = await crear();
      assert.deepEqual((await leer(id, cookies.encargado)).servicios, []);
    });

    test('lista los mantenimientos del más reciente al más antiguo, con quién los anotó', async () => {
      const id = await crear();
      // Dos cuentas con nombre propio (las de prueba comparten "Cuenta de prueba"): así, un join
      // al usuario equivocado daría otro nombre y la prueba lo vería.
      const encargado = await cuentaConNombre('encargado', 'Encargado del historial');
      const admin = await cuentaConNombre('administrador', 'Administrador del historial');
      // Se anotan fuera de orden: el historial se ordena por la fecha del servicio.
      await anotar(id, '2026-02-10', 'Limpieza interna', encargado.cookie);
      await anotar(id, '2026-05-20', 'Cambio de batería', encargado.cookie);
      await anotar(id, '2026-03-15', 'Actualización de sistema', admin.cookie);

      const { estado, servicios } = await leer(id, cookies.administrador);
      assert.equal(estado, 200);
      assert.deepEqual(
        servicios?.map((s) => [s.fecha, s.descripcion, s.registradoPor]),
        [
          ['2026-05-20', 'Cambio de batería', encargado.nombre],
          ['2026-03-15', 'Actualización de sistema', admin.nombre],
          ['2026-02-10', 'Limpieza interna', encargado.nombre],
        ],
      );
      const primero = servicios?.[0] as Servicio;
      assert.equal(typeof primero.id, 'number');
      assert.ok(!Number.isNaN(Date.parse(primero.creadoEn)));
    });

    test('dos servicios el mismo día: el anotado después va primero', async () => {
      const id = await crear();
      await anotar(id, '2026-04-01', 'Primero');
      await anotar(id, '2026-04-01', 'Segundo');
      const { servicios } = await leer(id, cookies.encargado);
      assert.deepEqual(
        servicios?.map((s) => s.descripcion),
        ['Segundo', 'Primero'],
      );
    });

    test('solo trae los mantenimientos de ese equipo', async () => {
      const a = await crear();
      const b = await crear();
      await anotar(a, '2026-04-01', 'Del equipo A');
      await anotar(b, '2026-04-02', 'Del equipo B');
      const { servicios } = await leer(a, cookies.encargado);
      assert.deepEqual(
        servicios?.map((s) => s.descripcion),
        ['Del equipo A'],
      );
    });

    test('un equipo dado de baja conserva su historial a la vista', async () => {
      const id = await crear();
      await anotar(id, '2026-04-01', 'Antes de la baja');
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, { motivo: 'Obsoleto' });
      const { estado, servicios } = await leer(id, cookies.encargado);
      assert.equal(estado, 200);
      assert.equal(servicios?.length, 1);
    });

    test('un equipo que no existe da 404 y un id inválido también', async () => {
      const inexistente = await leer(999999999, cookies.encargado);
      assert.equal(inexistente.estado, 404);
      assert.equal(inexistente.error, 'El equipo no existe');
      assert.equal((await leer('abc', cookies.encargado)).estado, 404);
    });
  });
});
