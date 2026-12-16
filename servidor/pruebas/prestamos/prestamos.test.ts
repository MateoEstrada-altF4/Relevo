import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { sumarDias } from '../../src/prestamos/modelo.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import {
  borrarUsuariosDePrueba,
  crearUsuarioDePrueba,
  asertarEstado,
  fijarEstado,
  TIPO_DE_PRUEBA,
} from '../ayudas.ts';

const ETIQUETA = 'prestamos';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
// Equipos y personas de prueba llevan estos prefijos para poder borrarlos al final.
const PREFIJO_SERIE = 'prueba-prestamos-';
const PREFIJO_PERSONA = 'Persona prueba prestamos';

interface PrestamoJson {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  persona: string;
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
  observacionesDevolucion: string | null;
  devolucionRegistradaPor: string | null;
  nota: string | null;
  registradoPor: string;
  creadoEn: string;
}

interface Cuerpo {
  prestamo?: PrestamoJson;
  prestamos?: PrestamoJson[];
  personas?: string[];
  total?: number;
  pagina?: number;
  paginas?: number;
  conteos?: { activos: number; vencidos: number; devueltos: number };
  error?: string;
  codigo?: string;
  conflicto?: { prestamoId: number; persona: string; registradoPor: string; creadoEn: string };
}

const hoy = () => new Date().toISOString().slice(0, 10);

describe('/api/prestamos con la base de datos real', () => {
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
    const equipos = `select id from equipo where numero_serie like '${PREFIJO_SERIE}%'`;
    await pool.query(
      `delete from auditoria where accion = 'corregir_fecha'
          and registro_id in (select id from prestamo where equipo_id in (${equipos}))`,
    );
    // Un préstamo eliminado ya no existe: su auditoría se reconoce por el equipo que guardó.
    await pool.query(
      `delete from auditoria where accion = 'eliminar_prestamo'
          and (datos->>'equipo_id')::int in (${equipos})`,
    );
    await pool.query(`delete from prestamo where equipo_id in (${equipos})`);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    await pool.query(`delete from persona where nombre ilike '${PREFIJO_PERSONA}%'`);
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
    return { estado: r.status, cuerpo: (texto ? JSON.parse(texto) : null) as Cuerpo | null };
  }

  // Un equipo de prueba en el estado pedido, con un número alto que no choca con los reales.
  async function crearEquipo(estado: EstadoEquipo = EstadoEquipo.DISPONIBLE): Promise<number> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into equipo (tipo_equipo_id, numero, numero_serie, estado, dado_de_baja_en)
       values ((select id from tipo_equipo where nombre = $5), $1, $2, $3::varchar,
               case when $3::varchar = $4 then now() end)
       returning id`,
      [
        randomInt(100_000, 2_000_000_000),
        `${PREFIJO_SERIE}${randomUUID().slice(0, 8)}`,
        estado,
        EstadoEquipo.DE_BAJA,
        TIPO_DE_PRUEBA,
      ],
    );
    return rows[0].id;
  }

  const nombreNuevo = () => `${PREFIJO_PERSONA} ${randomUUID().slice(0, 8)}`;

  function cuerpoPrestamo(equipoId: number, cambios: Record<string, unknown> = {}) {
    return {
      equipoId,
      persona: nombreNuevo(),
      fechaSalida: hoy(),
      fechaPrevista: sumarDias(hoy(), 7),
      ...cambios,
    };
  }

  async function contar(tabla: 'persona', condicion: string, valores: unknown[] = []) {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from ${tabla} where ${condicion}`,
      valores,
    );
    return rows[0].n;
  }

  async function estadoDe(equipoId: number): Promise<EstadoEquipo> {
    const { rows } = await pool.query<{ estado: EstadoEquipo }>(
      `select estado from equipo where id = $1`,
      [equipoId],
    );
    return rows[0].estado;
  }

  describe('permisos', () => {
    const rutas = [
      ['GET', '/api/prestamos'],
      ['GET', '/api/prestamos/1'],
      ['POST', '/api/prestamos'],
      ['DELETE', '/api/prestamos/1'],
      ['GET', '/api/personas'],
    ] as const;
    // Un GET no puede llevar cuerpo; el POST y el DELETE llevan uno vacío.
    const cuerpoDe = (metodo: string) => (metodo === 'GET' ? undefined : {});

    test('sin sesión todas las rutas responden 401', async () => {
      for (const [metodo, ruta] of rutas) {
        assert.equal(
          (await pedir(metodo, ruta, undefined, cuerpoDe(metodo))).estado,
          401,
          `${metodo} ${ruta}`,
        );
      }
    });

    test('el usuario no ve ni registra préstamos: 403', async () => {
      for (const [metodo, ruta] of rutas) {
        assert.equal(
          (await pedir(metodo, ruta, cookies.usuario, cuerpoDe(metodo))).estado,
          403,
          `${metodo} ${ruta}`,
        );
      }
    });

    test('el encargado y el administrador consultan: 200', async () => {
      for (const rol of ['encargado', 'administrador'] as const) {
        assert.equal((await pedir('GET', '/api/prestamos', cookies[rol])).estado, 200, rol);
        assert.equal((await pedir('GET', '/api/personas', cookies[rol])).estado, 200, rol);
      }
    });
  });

  describe('registrar', () => {
    test('crea el préstamo, deja el equipo prestado y crea la persona nueva', async () => {
      const equipoId = await crearEquipo();
      const datos = cuerpoPrestamo(equipoId, { nota: 'Con cargador' });
      const r = await pedir('POST', '/api/prestamos', cookies.encargado, datos);
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      const prestamo = r.cuerpo?.prestamo;
      assert.ok(prestamo);
      assert.equal(prestamo.persona, datos.persona);
      assert.equal(prestamo.equipo.id, equipoId);
      assert.equal(prestamo.equipo.tipo, TIPO_DE_PRUEBA);
      assert.equal(prestamo.fechaSalida, datos.fechaSalida);
      assert.equal(prestamo.fechaPrevista, datos.fechaPrevista);
      assert.equal(prestamo.fechaDevolucion, null);
      assert.equal(prestamo.nota, 'Con cargador');
      assert.equal(prestamo.registradoPor, 'Cuenta de prueba');
      asertarEstado(await estadoDe(equipoId), EstadoEquipo.PRESTADO);
      assert.equal(await contar('persona', 'nombre = $1', [datos.persona]), 1);
    });

    test('reutiliza la persona aunque cambien las mayúsculas y los espacios', async () => {
      const nombre = nombreNuevo();
      await pool.query(`insert into persona (nombre) values ($1)`, [nombre]);
      const variante = `  ${nombre.toUpperCase().replace(' ', '   ')} `;
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.administrador,
        cuerpoPrestamo(await crearEquipo(), { persona: variante }),
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo?.prestamo?.persona, nombre);
      assert.equal(await contar('persona', 'lower(nombre) = lower($1)', [nombre]), 1);
    });

    test('un equipo prestado, en mantenimiento o de baja da 409 y nada cambia', async () => {
      for (const estado of [
        EstadoEquipo.PRESTADO,
        EstadoEquipo.EN_MANTENIMIENTO,
        EstadoEquipo.DE_BAJA,
      ]) {
        const equipoId = await crearEquipo(estado);
        const datos = cuerpoPrestamo(equipoId);
        const r = await pedir('POST', '/api/prestamos', cookies.encargado, datos);
        assert.equal(r.estado, 409, estado);
        assert.equal(r.cuerpo?.error, 'El equipo ya no está disponible');
        // Sin préstamo abierto no hay a quién señalar: el 409 no trae "conflicto".
        assert.equal(r.cuerpo?.conflicto, undefined, estado);
        assert.equal(await estadoDe(equipoId), estado);
        assert.equal(await contar('persona', 'nombre = $1', [datos.persona]), 0, estado);
      }
    });

    test('cinco registros a la vez del mismo equipo: uno gana y los otros cuatro ven quién', async () => {
      const equipoId = await crearEquipo();
      const cuerpos = [1, 2, 3, 4, 5].map(() => cuerpoPrestamo(equipoId));
      const respuestas = await Promise.all(
        cuerpos.map((datos) => pedir('POST', '/api/prestamos', cookies.encargado, datos)),
      );
      const ganadores = respuestas.filter((r) => r.estado === 201);
      const perdedores = respuestas.filter((r) => r.estado === 409);
      assert.equal(ganadores.length, 1, JSON.stringify(respuestas.map((r) => r.estado)));
      assert.equal(perdedores.length, 4);
      const ganador = ganadores[0].cuerpo?.prestamo as PrestamoJson;
      for (const r of perdedores) {
        assert.equal(r.cuerpo?.error, 'El equipo ya no está disponible');
        assert.deepEqual(r.cuerpo?.conflicto, {
          prestamoId: ganador.id,
          persona: ganador.persona,
          registradoPor: ganador.registradoPor,
          creadoEn: ganador.creadoEn,
        });
      }
      const { rows } = await pool.query<{ n: number }>(
        `select count(*)::int as n from prestamo where equipo_id = $1 and fecha_devolucion is null`,
        [equipoId],
      );
      assert.equal(rows[0].n, 1);
      asertarEstado(await estadoDe(equipoId), EstadoEquipo.PRESTADO);
      // Solo existe la persona del ganador: los perdedores no dejaron a nadie creado.
      for (const datos of cuerpos) {
        const esperado = datos.persona === ganador.persona ? 1 : 0;
        assert.equal(await contar('persona', 'nombre = $1', [datos.persona]), esperado);
      }
    });

    test('un equipo que no existe da 400 y no crea la persona', async () => {
      const datos = cuerpoPrestamo(2_147_483_000);
      const r = await pedir('POST', '/api/prestamos', cookies.encargado, datos);
      assert.equal(r.estado, 400);
      assert.equal(r.cuerpo?.error, 'El equipo no existe');
      // El cliente decide con el código, no con el texto: el mensaje puede cambiar libremente.
      assert.equal(r.cuerpo?.codigo, 'EQUIPO_NO_EXISTE');
      assert.equal(await contar('persona', 'nombre = $1', [datos.persona]), 0);
    });

    test('la salida no puede ser anterior a la última devolución del equipo', async () => {
      const equipoId = await crearEquipo();
      const primero = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId, { fechaSalida: sumarDias(hoy(), -5) }),
      );
      assert.equal(primero.estado, 201);
      // Se devuelve hace dos días (la devolución es del Issue #11: aquí va por SQL).
      await pool.query(
        `update prestamo set fecha_devolucion = $2::date,
                devolucion_registrada_por = registrado_por where id = $1`,
        [primero.cuerpo?.prestamo?.id, sumarDias(hoy(), -2)],
      );
      await fijarEstado(pool, equipoId, EstadoEquipo.DISPONIBLE);

      const antes = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId, { fechaSalida: sumarDias(hoy(), -3) }),
      );
      assert.equal(antes.estado, 409);
      assert.match(
        antes.cuerpo?.error ?? '',
        /^Este equipo se devolvió el .+: la salida no puede ser anterior$/,
      );
      asertarEstado(await estadoDe(equipoId), EstadoEquipo.DISPONIBLE);

      const mismoDia = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId, { fechaSalida: sumarDias(hoy(), -2) }),
      );
      assert.equal(mismoDia.estado, 201, JSON.stringify(mismoDia.cuerpo));
    });

    test('dos registros a la vez con el mismo nombre nuevo usan la misma persona', async () => {
      // Otra transacción crea el mismo nombre y no confirma hasta que el registro ya está
      // esperando por el índice único: así la carrera ocurre siempre, no por casualidad.
      const nombre = nombreNuevo();
      const equipoId = await crearEquipo();
      const otra = await pool.connect();
      try {
        await otra.query('begin');
        await otra.query(`insert into persona (nombre) values ($1)`, [nombre]);
        const registro = pedir(
          'POST',
          '/api/prestamos',
          cookies.encargado,
          cuerpoPrestamo(equipoId, { persona: nombre }),
        );
        await new Promise((resolver) => setTimeout(resolver, 300));
        await otra.query('commit');
        const r = await registro;
        assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
        assert.equal(r.cuerpo?.prestamo?.persona, nombre);
        assert.equal(await contar('persona', 'nombre = $1', [nombre]), 1);
      } finally {
        otra.release();
      }
    });

    test('datos inválidos dan 400 antes de tocar la base', async () => {
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo(), { fechaPrevista: hoy() }),
      );
      assert.equal(r.estado, 400);
      assert.equal(r.cuerpo?.error, 'La fecha prevista debe ser posterior a la salida');
    });
  });

  describe('consultar', () => {
    test('la lista trae el préstamo con su equipo y su persona', async () => {
      const equipoId = await crearEquipo();
      const datos = cuerpoPrestamo(equipoId);
      const creado = await pedir('POST', '/api/prestamos', cookies.encargado, datos);
      const r = await pedir(
        'GET',
        `/api/prestamos?q=${encodeURIComponent(datos.persona)}`,
        cookies.encargado,
      );
      assert.equal(r.estado, 200);
      const enLista = r.cuerpo?.prestamos?.find((p) => p.id === creado.cuerpo?.prestamo?.id);
      assert.ok(enLista);
      assert.equal(enLista.persona, datos.persona);
      assert.equal(enLista.equipo.id, equipoId);
    });

    test('el detalle trae el préstamo; un id inexistente o no numérico da 404', async () => {
      const creado = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo()),
      );
      const id = creado.cuerpo?.prestamo?.id;
      const r = await pedir('GET', `/api/prestamos/${id}`, cookies.administrador);
      assert.equal(r.estado, 200);
      assert.deepEqual(r.cuerpo?.prestamo, creado.cuerpo?.prestamo);
      for (const ruta of ['/api/prestamos/abc', '/api/prestamos/999999999']) {
        const r404 = await pedir('GET', ruta, cookies.encargado);
        assert.equal(r404.estado, 404, ruta);
        assert.equal(r404.cuerpo?.error, 'El préstamo no existe');
      }
    });

    test('las personas se listan para sugerirlas', async () => {
      const nombre = nombreNuevo();
      await pool.query(`insert into persona (nombre) values ($1)`, [nombre]);
      const r = await pedir('GET', '/api/personas', cookies.encargado);
      assert.ok(r.cuerpo?.personas?.includes(nombre));
    });
  });

  describe('corregir', () => {
    async function registrar(): Promise<PrestamoJson> {
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo()),
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      return r.cuerpo?.prestamo as PrestamoJson;
    }

    async function auditoriaDe(id: number) {
      const { rows } = await pool.query<{ motivo: string | null; datos: unknown }>(
        `select motivo, datos from auditoria
          where accion = 'corregir_fecha' and registro_id = $1 order by id`,
        [id],
      );
      return rows;
    }

    test('cambiar la fecha prevista deja una fila en la auditoría con antes y después', async () => {
      const prestamo = await registrar();
      const nueva = sumarDias(prestamo.fechaPrevista, 3);
      const r = await pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.administrador, {
        fechaPrevista: nueva,
        motivo: 'Lo pidió el profesor',
      });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo?.prestamo?.fechaPrevista, nueva);
      assert.deepEqual(await auditoriaDe(prestamo.id), [
        {
          motivo: 'Lo pidió el profesor',
          datos: { fecha_prevista: { antes: prestamo.fechaPrevista, despues: nueva } },
        },
      ]);
    });

    test('la misma fecha, o solo la nota, no dejan rastro en la auditoría', async () => {
      const prestamo = await registrar();
      const mismaFecha = await pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.encargado, {
        fechaPrevista: prestamo.fechaPrevista,
      });
      assert.equal(mismaFecha.estado, 200);
      const soloNota = await pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.encargado, {
        nota: 'Sin mouse',
      });
      assert.equal(soloNota.estado, 200);
      assert.equal(soloNota.cuerpo?.prestamo?.nota, 'Sin mouse');
      assert.deepEqual(await auditoriaDe(prestamo.id), []);
    });

    test('varias correcciones a la vez dejan una auditoría encadenada', async () => {
      const prestamo = await registrar();
      const fechas = [1, 2, 3, 4, 5, 6].map((dias) => sumarDias(prestamo.fechaPrevista, dias));
      const respuestas = await Promise.all(
        fechas.map((fechaPrevista) =>
          pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.encargado, { fechaPrevista }),
        ),
      );
      for (const r of respuestas) assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));

      // Cada "antes" tiene que ser el "despues" de la corrección anterior.
      const filas = (await auditoriaDe(prestamo.id)).map(
        (fila) =>
          (fila.datos as { fecha_prevista: { antes: string; despues: string } }).fecha_prevista,
      );
      let actual = prestamo.fechaPrevista;
      for (const { antes, despues } of filas) {
        assert.equal(antes, actual, JSON.stringify(filas));
        actual = despues;
      }
      const final = await pedir('GET', `/api/prestamos/${prestamo.id}`, cookies.encargado);
      assert.equal(final.cuerpo?.prestamo?.fechaPrevista, actual);
    });

    test('una fecha prevista que no es posterior a la salida da 400 y nada cambia', async () => {
      const prestamo = await registrar();
      const r = await pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.encargado, {
        fechaPrevista: prestamo.fechaSalida,
      });
      assert.equal(r.estado, 400);
      assert.equal(r.cuerpo?.error, 'La fecha prevista debe ser posterior a la salida');
      const detalle = await pedir('GET', `/api/prestamos/${prestamo.id}`, cookies.encargado);
      assert.equal(detalle.cuerpo?.prestamo?.fechaPrevista, prestamo.fechaPrevista);
      assert.deepEqual(await auditoriaDe(prestamo.id), []);
    });

    test('un préstamo devuelto no se corrige: 409', async () => {
      const prestamo = await registrar();
      await pool.query(
        `update prestamo set fecha_devolucion = fecha_salida,
                devolucion_registrada_por = registrado_por where id = $1`,
        [prestamo.id],
      );
      const r = await pedir('PATCH', `/api/prestamos/${prestamo.id}`, cookies.encargado, {
        nota: 'tarde',
      });
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.error, 'El préstamo ya se devolvió y no se puede corregir');
    });

    test('un préstamo inexistente da 404 y el usuario recibe 403', async () => {
      const cuerpo = { nota: 'x' };
      assert.equal(
        (await pedir('PATCH', '/api/prestamos/999999999', cookies.encargado, cuerpo)).estado,
        404,
      );
      assert.equal((await pedir('PATCH', '/api/prestamos/1', cookies.usuario, cuerpo)).estado, 403);
    });
  });

  describe('eliminar', () => {
    async function registrar(cambios: Record<string, unknown> = {}): Promise<PrestamoJson> {
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo(), cambios),
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      return r.cuerpo?.prestamo as PrestamoJson;
    }

    const eliminar = (id: number, cuerpo: unknown, rol: Rol = 'encargado') =>
      pedir('DELETE', `/api/prestamos/${id}`, cookies[rol], cuerpo);

    const existe = async (id: number) =>
      (await pedir('GET', `/api/prestamos/${id}`, cookies.encargado)).estado === 200;

    async function auditoriaDe(equipoId: number) {
      const { rows } = await pool.query<{
        usuario_id: number;
        registro_id: number;
        motivo: string;
        datos: Record<string, unknown>;
      }>(
        `select usuario_id, registro_id, motivo, datos from auditoria
          where accion = 'eliminar_prestamo' and (datos->>'equipo_id')::int = $1 order by id`,
        [equipoId],
      );
      return rows;
    }

    test('elimina, libera el equipo y deja una fila en la auditoría con los datos mínimos', async () => {
      const prestamo = await registrar();
      const { rows: quien } = await pool.query<{ registrado_por: number }>(
        `select registrado_por from prestamo where id = $1`,
        [prestamo.id],
      );
      const r = await eliminar(prestamo.id, { motivo: '  Escogí el equipo equivocado  ' });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      assert.equal(await existe(prestamo.id), false);
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.DISPONIBLE);

      const filas = await auditoriaDe(prestamo.equipo.id);
      assert.equal(filas.length, 1, JSON.stringify(filas));
      assert.equal(filas[0].registro_id, prestamo.id);
      assert.equal(filas[0].motivo, 'Escogí el equipo equivocado');
      assert.deepEqual(filas[0].datos, {
        equipo_id: prestamo.equipo.id,
        persona: prestamo.persona,
        fecha_salida: prestamo.fechaSalida,
        fecha_prevista: prestamo.fechaPrevista,
        registrado_por: prestamo.registradoPor,
        // El nombre puede cambiar con el tiempo; el id sigue identificando a la cuenta.
        registrado_por_id: quien[0].registrado_por,
      });
    });

    test('si el equipo pasó a mantenimiento, el préstamo se elimina y el equipo no cambia', async () => {
      const prestamo = await registrar();
      await fijarEstado(pool, prestamo.equipo.id, EstadoEquipo.EN_MANTENIMIENTO);
      const r = await eliminar(prestamo.id, { motivo: 'Error' });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      assert.equal(await existe(prestamo.id), false);
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.EN_MANTENIMIENTO);
    });

    test('el administrador también puede; el usuario recibe 403 y nada cambia', async () => {
      const prestamo = await registrar();
      assert.equal((await eliminar(prestamo.id, { motivo: 'x' }, 'usuario')).estado, 403);
      assert.equal(await existe(prestamo.id), true);
      assert.equal((await eliminar(prestamo.id, { motivo: 'Error' }, 'administrador')).estado, 200);
    });

    test('sin motivo, con solo espacios o de más de 500 caracteres: 400 y nada cambia', async () => {
      const prestamo = await registrar();
      for (const cuerpo of [{}, { motivo: '' }, { motivo: '   ' }, { motivo: 'x'.repeat(501) }]) {
        const r = await eliminar(prestamo.id, cuerpo);
        assert.equal(r.estado, 400, JSON.stringify(cuerpo).slice(0, 40));
        assert.ok(r.cuerpo?.error);
      }
      assert.equal(await existe(prestamo.id), true);
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.PRESTADO);
      assert.deepEqual(await auditoriaDe(prestamo.equipo.id), []);
    });

    test('un préstamo devuelto no se elimina: 409 y todo queda como estaba', async () => {
      const prestamo = await registrar();
      await pool.query(
        `update prestamo set fecha_devolucion = fecha_salida,
                devolucion_registrada_por = registrado_por where id = $1`,
        [prestamo.id],
      );
      const r = await eliminar(prestamo.id, { motivo: 'Error' });
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.error, 'El préstamo ya se devolvió y no se puede eliminar');
      assert.equal(await existe(prestamo.id), true);
      assert.deepEqual(await auditoriaDe(prestamo.equipo.id), []);
      assert.equal(await contar('persona', 'nombre = $1', [prestamo.persona]), 1);
    });

    test('un préstamo inexistente o un id que no es número dan 404', async () => {
      assert.equal((await eliminar(999999999, { motivo: 'Error' })).estado, 404);
      const r = await pedir('DELETE', '/api/prestamos/abc', cookies.encargado, { motivo: 'x' });
      assert.equal(r.estado, 404);
    });

    test('la persona sin otros préstamos se borra; con otro préstamo se conserva', async () => {
      const sola = await registrar();
      assert.equal((await eliminar(sola.id, { motivo: 'Error' })).estado, 200);
      assert.equal(await contar('persona', 'nombre = $1', [sola.persona]), 0);

      const primero = await registrar();
      const segundo = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo(), { persona: primero.persona.toUpperCase() }),
      );
      assert.equal(segundo.estado, 201, JSON.stringify(segundo.cuerpo));
      assert.equal((await eliminar(primero.id, { motivo: 'Error' })).estado, 200);
      assert.equal(await contar('persona', 'lower(nombre) = lower($1)', [primero.persona]), 1);
    });

    test('la persona con cuenta (usuario_id) no se borra', async () => {
      const prestamo = await registrar();
      await pool.query(
        `update persona set usuario_id = (select id from usuario where email like $2 limit 1)
          where nombre = $1`,
        [prestamo.persona, `%${ETIQUETA}%`],
      );
      try {
        assert.equal((await eliminar(prestamo.id, { motivo: 'Error' })).estado, 200);
        assert.equal(await contar('persona', 'nombre = $1', [prestamo.persona]), 1);
      } finally {
        // Si una aserción falla, la persona no puede quedar ligada a una cuenta de prueba: el
        // "after" no podría borrar la cuenta (llave foránea).
        await pool.query(`update persona set usuario_id = null where nombre = $1`, [
          prestamo.persona,
        ]);
      }
    });

    test('tres eliminaciones a la vez: una 200, dos 404 y una sola fila de auditoría', async () => {
      const prestamo = await registrar();
      const respuestas = await Promise.all(
        [1, 2, 3].map(() => eliminar(prestamo.id, { motivo: 'Error' })),
      );
      assert.deepEqual(respuestas.map((r) => r.estado).sort(), [200, 404, 404]);
      assert.equal((await auditoriaDe(prestamo.equipo.id)).length, 1);
    });

    test('eliminar y registrar a la vez con la misma persona no rompe el registro', async () => {
      for (let ronda = 0; ronda < 5; ronda++) {
        const nuevo = await registrar();
        const otroEquipo = await crearEquipo();
        const [borrado, registro] = await Promise.all([
          eliminar(nuevo.id, { motivo: 'Error' }),
          pedir(
            'POST',
            '/api/prestamos',
            cookies.encargado,
            cuerpoPrestamo(otroEquipo, { persona: nuevo.persona }),
          ),
        ]);
        assert.equal(borrado.estado, 200, JSON.stringify(borrado.cuerpo));
        assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
        assert.equal(await contar('persona', 'lower(nombre) = lower($1)', [nuevo.persona]), 1);
      }
    });

    test('el equipo eliminado se puede volver a prestar', async () => {
      const prestamo = await registrar();
      assert.equal((await eliminar(prestamo.id, { motivo: 'Error' })).estado, 200);
      const otra = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(prestamo.equipo.id),
      );
      assert.equal(otra.estado, 201, JSON.stringify(otra.cuerpo));
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.PRESTADO);
    });
  });

  describe('devolver', () => {
    async function registrar(cambios: Record<string, unknown> = {}): Promise<PrestamoJson> {
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo(), cambios),
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      return r.cuerpo?.prestamo as PrestamoJson;
    }

    const devolver = (id: number | string, cuerpo: unknown, rol: Rol = 'encargado') =>
      pedir('POST', `/api/prestamos/${id}/devolucion`, cookies[rol], cuerpo);

    const abierto = async (id: number) =>
      (await pedir('GET', `/api/prestamos/${id}`, cookies.encargado)).cuerpo?.prestamo
        ?.fechaDevolucion === null;

    test('cierra el préstamo, deja el equipo disponible y guarda quién y las observaciones', async () => {
      const prestamo = await registrar();
      const r = await devolver(prestamo.id, {
        fechaDevolucion: hoy(),
        observaciones: '  Volvió con el cable  ',
      });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo?.prestamo?.fechaDevolucion, hoy());
      assert.equal(r.cuerpo?.prestamo?.observacionesDevolucion, 'Volvió con el cable');
      assert.equal(r.cuerpo?.prestamo?.devolucionRegistradaPor, prestamo.registradoPor);
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.DISPONIBLE);
      const { rows } = await pool.query<{ n: number }>(
        `select count(*)::int as n from prestamo p join usuario u on u.id = p.devolucion_registrada_por
          where p.id = $1`,
        [prestamo.id],
      );
      assert.equal(rows[0].n, 1);
    });

    test('las observaciones son opcionales: sin ellas o en blanco quedan en null', async () => {
      const a = await registrar();
      const b = await registrar();
      assert.equal(
        (await devolver(a.id, { fechaDevolucion: hoy() })).cuerpo?.prestamo
          ?.observacionesDevolucion,
        null,
      );
      const r = await devolver(b.id, { fechaDevolucion: hoy(), observaciones: '   ' });
      assert.equal(r.cuerpo?.prestamo?.observacionesDevolucion, null);
    });

    test('sin sesión recibe 401, el usuario 403 y el administrador puede; sin cambios para los dos primeros', async () => {
      const prestamo = await registrar();
      assert.equal(
        (
          await pedir('POST', `/api/prestamos/${prestamo.id}/devolucion`, undefined, {
            fechaDevolucion: hoy(),
          })
        ).estado,
        401,
      );
      assert.equal(
        (await devolver(prestamo.id, { fechaDevolucion: hoy() }, 'usuario')).estado,
        403,
      );
      assert.equal(await abierto(prestamo.id), true);
      assert.equal(
        (await devolver(prestamo.id, { fechaDevolucion: hoy() }, 'administrador')).estado,
        200,
      );
    });

    test('fecha futura, anterior a la salida, inválida, ausente u observaciones largas: 400 y nada cambia', async () => {
      const prestamo = await registrar();
      const casos: unknown[] = [
        { fechaDevolucion: sumarDias(hoy(), 2) },
        { fechaDevolucion: sumarDias(hoy(), -1) },
        { fechaDevolucion: '2026-02-30' },
        { fechaDevolucion: 'ayer' },
        {},
        null,
        { fechaDevolucion: hoy(), observaciones: 'x'.repeat(501) },
      ];
      for (const cuerpo of casos) {
        const r = await devolver(prestamo.id, cuerpo);
        assert.equal(r.estado, 400, JSON.stringify(cuerpo)?.slice(0, 50));
        assert.ok(r.cuerpo?.error);
      }
      assert.equal(await abierto(prestamo.id), true);
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.PRESTADO);
    });

    test('la fecha de mañana UTC (margen por la zona de quien registra) se acepta', async () => {
      const prestamo = await registrar();
      const r = await devolver(prestamo.id, { fechaDevolucion: sumarDias(hoy(), 1) });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    });

    test('un préstamo ya devuelto da 409 y no cambia nada', async () => {
      const prestamo = await registrar();
      assert.equal(
        (await devolver(prestamo.id, { fechaDevolucion: hoy(), observaciones: 'Primera' })).estado,
        200,
      );
      const r = await devolver(prestamo.id, { fechaDevolucion: hoy(), observaciones: 'Segunda' });
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.error, 'El préstamo ya se devolvió');
      const actual = await pedir('GET', `/api/prestamos/${prestamo.id}`, cookies.encargado);
      assert.equal(actual.cuerpo?.prestamo?.observacionesDevolucion, 'Primera');
    });

    test('un préstamo inexistente o un id que no es número dan 404', async () => {
      assert.equal((await devolver(999999999, { fechaDevolucion: hoy() })).estado, 404);
      assert.equal((await devolver('abc', { fechaDevolucion: hoy() })).estado, 404);
    });

    test('dos devoluciones a la vez: una da 200 y la otra 409', async () => {
      for (let ronda = 0; ronda < 5; ronda++) {
        const prestamo = await registrar();
        const resultados = await Promise.all([
          devolver(prestamo.id, { fechaDevolucion: hoy() }),
          devolver(prestamo.id, { fechaDevolucion: hoy() }),
        ]);
        assert.deepEqual(resultados.map((r) => r.estado).sort(), [200, 409]);
        asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.DISPONIBLE);
      }
    });

    test('si el equipo pasó a mantenimiento, el préstamo se cierra y el equipo no cambia', async () => {
      const prestamo = await registrar();
      await fijarEstado(pool, prestamo.equipo.id, EstadoEquipo.EN_MANTENIMIENTO);
      const r = await devolver(prestamo.id, { fechaDevolucion: hoy() });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      asertarEstado(await estadoDe(prestamo.equipo.id), EstadoEquipo.EN_MANTENIMIENTO);
    });

    test('un préstamo abierto trae las columnas de devolución en null', async () => {
      const prestamo = await registrar();
      assert.equal(prestamo.observacionesDevolucion, null);
      assert.equal(prestamo.devolucionRegistradaPor, null);
    });
  });
  describe('lista por estado, búsqueda y páginas', () => {
    async function prestar(persona: string, salida: number, prevista: number) {
      const r = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(await crearEquipo(), {
          persona,
          fechaSalida: sumarDias(hoy(), salida),
          fechaPrevista: sumarDias(hoy(), prevista),
        }),
      );
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      return r.cuerpo?.prestamo as PrestamoJson;
    }

    const token = () => randomUUID().slice(0, 8);
    const lista = (parametros: Record<string, string>) =>
      pedir('GET', `/api/prestamos?${new URLSearchParams(parametros)}`, cookies.encargado);
    const idsDe = (r: { cuerpo: Cuerpo | null }) => r.cuerpo?.prestamos?.map((p) => p.id);

    // Cuatro préstamos de una misma persona (el token los aísla de los demás): uno activo, uno que
    // vence hoy, uno vencido ayer y uno devuelto.
    async function cuatro() {
      const marca = token();
      const nombre = `${PREFIJO_PERSONA} ${marca}`;
      const activo = await prestar(nombre, 0, 3);
      const venceHoy = await prestar(nombre, -2, 0);
      const vencido = await prestar(nombre, -3, -1);
      const devuelto = await prestar(nombre, -3, 5);
      const d = await pedir('POST', `/api/prestamos/${devuelto.id}/devolucion`, cookies.encargado, {
        fechaDevolucion: hoy(),
      });
      assert.equal(d.estado, 200, JSON.stringify(d.cuerpo));
      return { marca, activo, venceHoy, vencido, devuelto };
    }

    test('cada filtro devuelve solo lo suyo; vence hoy es activo y ayer es vencido', async () => {
      const { marca, activo, venceHoy, vencido, devuelto } = await cuatro();
      const con = (estado: string) => lista({ estado, q: marca, hoy: hoy() });
      assert.deepEqual(idsDe(await con('activos')), [venceHoy.id, activo.id]);
      assert.deepEqual(idsDe(await con('vencidos')), [vencido.id]);
      assert.deepEqual(idsDe(await con('devueltos')), [devuelto.id]);
      // Sin filtro, los abiertos por fecha prevista y luego los devueltos.
      const todos = await con('todos');
      assert.deepEqual(idsDe(todos), [vencido.id, venceHoy.id, activo.id, devuelto.id]);
      assert.equal(todos.cuerpo?.total, 4);
    });

    test('sin estado ni hoy: todos, con el hoy UTC del servidor', async () => {
      const { marca } = await cuatro();
      const r = await lista({ q: marca });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo?.total, 4);
      assert.equal(r.cuerpo?.pagina, 1);
      assert.equal(r.cuerpo?.paginas, 1);
    });

    test('el hoy del cliente manda: un día después, lo que vencía hoy ya está vencido', async () => {
      const { marca, venceHoy, vencido } = await cuatro();
      const manana = await lista({ estado: 'vencidos', q: marca, hoy: sumarDias(hoy(), 1) });
      assert.deepEqual(idsDe(manana), [vencido.id, venceHoy.id]);
      // Y un día antes, lo vencido ayer apenas vence hoy.
      const ayer = await lista({ estado: 'vencidos', q: marca, hoy: sumarDias(hoy(), -1) });
      assert.deepEqual(idsDe(ayer), []);
    });

    test('un hoy fuera de un día de margen, mal escrito o repetido da 400', async () => {
      for (const hoyMalo of [sumarDias(hoy(), 2), sumarDias(hoy(), -2), '2026-02-30', 'hoy']) {
        const r = await lista({ hoy: hoyMalo });
        assert.equal(r.estado, 400, hoyMalo);
        assert.ok(r.cuerpo?.error);
      }
      const repetido = await pedir('GET', '/api/prestamos?hoy=a&hoy=b', cookies.encargado);
      assert.equal(repetido.estado, 400);
    });

    test('un estado desconocido o una página que no es un entero positivo dan 400', async () => {
      const casos: Record<string, string>[] = [
        { estado: 'cerrados' },
        { pagina: '0' },
        { pagina: '-1' },
        { pagina: '1.5' },
        { pagina: 'abc' },
        { pagina: '99999999999999999999' },
      ];
      for (const parametros of casos) {
        const r = await lista(parametros);
        assert.equal(r.estado, 400, JSON.stringify(parametros));
        assert.ok(r.cuerpo?.error);
      }
    });

    test('páginas de 20: total, paginas, y una página fuera de rango devuelve la última', async () => {
      const marca = token();
      for (let i = 0; i < 21; i++) await prestar(`${PREFIJO_PERSONA} ${marca}`, 0, 7);
      const primera = await lista({ q: marca });
      assert.equal(primera.cuerpo?.prestamos?.length, 20);
      assert.equal(primera.cuerpo?.total, 21);
      assert.equal(primera.cuerpo?.paginas, 2);
      const segunda = await lista({ q: marca, pagina: '2' });
      assert.equal(segunda.cuerpo?.prestamos?.length, 1);
      assert.equal(segunda.cuerpo?.pagina, 2);
      const lejos = await lista({ q: marca, pagina: '999' });
      assert.equal(lejos.cuerpo?.pagina, 2);
      assert.deepEqual(idsDe(lejos), idsDe(segunda));
      // Sin resultados: una sola página vacía.
      const nada = await lista({ q: `nadie-${marca}` });
      assert.deepEqual(
        [
          nada.cuerpo?.total,
          nada.cuerpo?.pagina,
          nada.cuerpo?.paginas,
          nada.cuerpo?.prestamos?.length,
        ],
        [0, 1, 1, 0],
      );
    });

    test('los conteos son de todo el historial: no cambian con la búsqueda ni con el filtro', async () => {
      // Los conteos son de TODA la tabla, y otros archivos de prueba (las solicitudes, las
      // operaciones cruzadas) crean, devuelven y borran préstamos a la vez. Si uno lo hace entre las
      // dos lecturas, las diferencias no son las de esta prueba: se repite sin dar por mala la
      // primera medición. Si de verdad los conteos dependieran del filtro, fallarían todas las veces.
      let diferencias: number[] = [];
      for (let intento = 0; intento < 10; intento++) {
        const antes = await lista({ q: 'sin-coincidencias-' + token(), estado: 'devueltos' });
        assert.equal(antes.cuerpo?.total, 0);
        await cuatro();
        const despues = await lista({ q: 'sin-coincidencias-' + token(), estado: 'devueltos' });
        const a = antes.cuerpo?.conteos;
        const d = despues.cuerpo?.conteos;
        assert.ok(a && d);
        diferencias = [d.activos - a.activos, d.vencidos - a.vencidos, d.devueltos - a.devueltos];
        // Cuatro préstamos nuevos: dos activos (incluye el que vence hoy), uno vencido, uno devuelto.
        if (diferencias.join() === '2,1,1') break;
        await new Promise((resolver) => setTimeout(resolver, 500));
      }
      assert.deepEqual(diferencias, [2, 1, 1]);
    });

    test('la búsqueda ignora mayúsculas y acentos, y encuentra por equipo y por persona', async () => {
      const marca = token();
      const prestamo = await prestar(`${PREFIJO_PERSONA} Pérez ${marca}`, 0, 7);
      for (const q of [`perez ${marca}`, `PÉREZ ${marca.toUpperCase()}`, `pérez ${marca}`]) {
        assert.deepEqual(idsDe(await lista({ q })), [prestamo.id], q);
      }
      const porEquipo = await lista({ q: `LAPTOP ${prestamo.equipo.numero}` });
      assert.deepEqual(idsDe(porEquipo), [prestamo.id]);
    });

    test('se encuentra por el nombre visible del equipo, con su número de dos cifras', async () => {
      const marca = token();
      const prestamo = await prestar(`${PREFIJO_PERSONA} ${marca}`, 0, 7);
      // Igual que `nombreDe` en el cliente: tipo con mayúscula inicial + número de dos cifras.
      const tipo = prestamo.equipo.tipo;
      const visible = `${tipo[0].toUpperCase()}${tipo.slice(1)} ${String(prestamo.equipo.numero).padStart(2, '0')}`;
      assert.deepEqual(idsDe(await lista({ q: `${visible} ${PREFIJO_PERSONA} ${marca}` })), [
        prestamo.id,
      ]);
    });

    test('la búsqueda ignora cualquier tilde, no solo las del español', async () => {
      const marca = token();
      const prestamo = await prestar(`${PREFIJO_PERSONA} João Çelik Åsa Žofia ${marca}`, 0, 7);
      for (const q of [`joao celik asa zofia ${marca}`, `JOÃO ÇELIK ÅSA ŽOFIA ${marca}`]) {
        assert.deepEqual(idsDe(await lista({ q })), [prestamo.id], q);
      }
    });

    test('% _ y \\ en la búsqueda se toman como texto, no como comodines', async () => {
      const marca = token();
      await prestar(`${PREFIJO_PERSONA} ${marca}`, 0, 7);
      for (const q of [`%${marca}`, `_${marca.slice(1)}`, `\\${marca}`, '%']) {
        const r = await lista({ q });
        assert.equal(r.estado, 200, q);
        assert.equal(r.cuerpo?.total, 0, q);
      }
    });
  });
  describe('recorrido completo', () => {
    test('prestar, ver en activos, devolver, ver en devueltos y volver a prestar el mismo equipo', async () => {
      const marca = randomUUID().slice(0, 8);
      const equipoId = await crearEquipo();
      const lista = async (estado: string) =>
        (
          await pedir(
            'GET',
            `/api/prestamos?estado=${estado}&q=${marca}&hoy=${hoy()}`,
            cookies.encargado,
          )
        ).cuerpo?.prestamos?.map((p) => p.id);

      // 1. Se presta: el equipo sale como prestado y el préstamo aparece en activos.
      const registro = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId, { persona: `${PREFIJO_PERSONA} ${marca}` }),
      );
      assert.equal(registro.estado, 201, JSON.stringify(registro.cuerpo));
      const id = registro.cuerpo?.prestamo?.id as number;
      asertarEstado(await estadoDe(equipoId), EstadoEquipo.PRESTADO);
      assert.deepEqual(await lista('activos'), [id]);
      assert.deepEqual(await lista('devueltos'), []);

      // 2. Mientras esté prestado, otro préstamo del mismo equipo se rechaza.
      const doble = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId),
      );
      assert.equal(doble.estado, 409);

      // 3. Se devuelve: pasa de activos a devueltos y el equipo queda disponible.
      const devolucion = await pedir('POST', `/api/prestamos/${id}/devolucion`, cookies.encargado, {
        fechaDevolucion: hoy(),
        observaciones: 'Todo en orden',
      });
      assert.equal(devolucion.estado, 200, JSON.stringify(devolucion.cuerpo));
      assert.deepEqual(await lista('activos'), []);
      assert.deepEqual(await lista('vencidos'), []);
      assert.deepEqual(await lista('devueltos'), [id]);
      asertarEstado(await estadoDe(equipoId), EstadoEquipo.DISPONIBLE);

      // 4. Ya devuelto: no se puede devolver, corregir ni eliminar.
      assert.equal(
        (
          await pedir('POST', `/api/prestamos/${id}/devolucion`, cookies.encargado, {
            fechaDevolucion: hoy(),
          })
        ).estado,
        409,
      );
      assert.equal(
        (await pedir('PATCH', `/api/prestamos/${id}`, cookies.encargado, { nota: 'x' })).estado,
        409,
      );
      assert.equal(
        (await pedir('DELETE', `/api/prestamos/${id}`, cookies.encargado, { motivo: 'x' })).estado,
        409,
      );

      // 5. El mismo equipo se presta otra vez: el historial conserva los dos préstamos.
      const otro = await pedir(
        'POST',
        '/api/prestamos',
        cookies.encargado,
        cuerpoPrestamo(equipoId, { persona: `${PREFIJO_PERSONA} ${marca}` }),
      );
      assert.equal(otro.estado, 201, JSON.stringify(otro.cuerpo));
      assert.deepEqual(await lista('activos'), [otro.cuerpo?.prestamo?.id]);
      assert.deepEqual(await lista('devueltos'), [id]);
      assert.equal((await lista('todos'))?.length, 2);
    });
  });
});
