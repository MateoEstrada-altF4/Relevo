import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool, type ConsultaBd } from '../../src/bd.ts';
import { corregirPrestamo, eliminarPrestamo } from '../../src/prestamos/datos.ts';
import { revisar } from '../../src/revision/revisar.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import {
  asertarEstado,
  borrarUsuariosDePrueba,
  crearUsuarioDePrueba,
  TIPO_DE_PRUEBA,
} from '../ayudas.ts';
import { borrarCorridasDePrueba } from '../ayudasRevision.ts';

const ETIQUETA = 'cruzada';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
const PREFIJO_SERIE = 'prueba-cruzada-';
const PREFIJO_PERSONA = 'Persona prueba cruzada';
const RONDAS = 10;

const dia = (desdeHoy: number) =>
  new Date(Date.now() + desdeHoy * 864e5).toISOString().slice(0, 10);

interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown> | null;
}

// Cada prueba lanza DOS operaciones distintas sobre la misma fila a la vez (las carreras de una
// misma operación ya tienen sus pruebas en cada archivo). Ninguna respuesta puede ser un 5xx y lo
// que queda en la base tiene que ser coherente con lo que cada respuesta dijo.
describe('operaciones distintas a la vez sobre lo mismo, con la base real', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  const cookies = {} as Record<Rol, string>;
  const usuarios = {} as Record<Rol, number>;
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
    for (const rol of ['administrador', 'encargado'] as const) {
      const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, { rol });
      const r = await fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: cuenta.email, password: cuenta.password }),
      });
      assert.equal(r.status, 200);
      cookies[rol] = (r.headers.getSetCookie()[0] ?? '').split(';')[0];
      usuarios[rol] = cuenta.id;
    }
  });

  after(async () => {
    servidor.close();
    const equipos = `select id from equipo where numero_serie like '${PREFIJO_SERIE}%'`;
    // La auditoría de estas pruebas es toda de cuentas «cruzada»: la borra borrarUsuariosDePrueba.
    await pool.query(`delete from prestamo where equipo_id in (${equipos})`);
    await pool.query(`delete from mantenimiento where equipo_id in (${equipos})`);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    await borrarCorridasDePrueba(pool, ejecuciones);
    await pool.query(`delete from persona where nombre like '${PREFIJO_PERSONA}%'`);
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

  async function pedir(metodo: string, ruta: string, rol: Rol, json?: unknown): Promise<Respuesta> {
    const headers: Record<string, string> = { cookie: cookies[rol] };
    if (json !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`${url}${ruta}`, {
      method: metodo,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? (JSON.parse(texto) as Respuesta['cuerpo']) : null };
  }

  async function crearEquipo(): Promise<number> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into equipo (tipo_equipo_id, numero, numero_serie, estado)
       values ((select id from tipo_equipo where nombre = $4), $1, $2, $3)
       returning id`,
      [
        randomInt(100_000, 2_000_000_000),
        `${PREFIJO_SERIE}${randomUUID().slice(0, 8)}`,
        EstadoEquipo.DISPONIBLE,
        TIPO_DE_PRUEBA,
      ],
    );
    return rows[0].id;
  }

  // Un préstamo abierto, hecho por la API como en la vida real. Con `vencido` ya pasó su fecha.
  async function prestar(
    vencido = false,
  ): Promise<{ id: number; equipoId: number; prevista: string }> {
    const equipoId = await crearEquipo();
    const prevista = vencido ? dia(-3) : dia(7);
    const r = await pedir('POST', '/api/prestamos', 'encargado', {
      equipoId,
      persona: `${PREFIJO_PERSONA} ${randomUUID().slice(0, 8)}`,
      fechaSalida: vencido ? dia(-6) : dia(0),
      fechaPrevista: prevista,
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    return { id: (r.cuerpo as { prestamo: { id: number } }).prestamo.id, equipoId, prevista };
  }

  const sinError5xx = (...respuestas: Respuesta[]) => {
    for (const r of respuestas) {
      assert.ok(r.estado < 500, `respuesta ${r.estado}: ${JSON.stringify(r.cuerpo)}`);
    }
  };

  async function contarAuditoria(accion: string, donde: string, valor: number): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from auditoria where accion = $1 and ${donde} = $2`,
      [accion, valor],
    );
    return rows[0].n;
  }

  test('devolver y corregir a la vez: queda devuelto una sola vez y la fecha es válida', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const prestamo = await prestar();
      const nueva = dia(14);
      const [devolucion, correccion] = await Promise.all([
        pedir('POST', `/api/prestamos/${prestamo.id}/devolucion`, 'encargado', {
          fechaDevolucion: dia(0),
        }),
        pedir('PATCH', `/api/prestamos/${prestamo.id}`, 'administrador', { fechaPrevista: nueva }),
      ]);
      sinError5xx(devolucion, correccion);
      assert.equal(devolucion.estado, 200, JSON.stringify(devolucion.cuerpo));
      assert.ok([200, 409].includes(correccion.estado), JSON.stringify(correccion.cuerpo));

      const { rows } = await pool.query<{ devuelto: boolean; prevista: string }>(
        `select fecha_devolucion is not null as devuelto, fecha_prevista::text as prevista
           from prestamo where id = $1`,
        [prestamo.id],
      );
      assert.equal(rows[0].devuelto, true);
      assert.equal(rows[0].prevista, correccion.estado === 200 ? nueva : prestamo.prevista);
      // Cada corrección que dijo 200 dejó exactamente una fila de auditoría; la que no, ninguna.
      assert.equal(
        await contarAuditoria('corregir_fecha', 'registro_id', prestamo.id),
        correccion.estado === 200 ? 1 : 0,
      );
    }
  });

  test('corregir y eliminar a la vez: o queda eliminado o queda corregido, nunca a medias', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const prestamo = await prestar();
      const nueva = dia(14);
      const [correccion, eliminacion] = await Promise.all([
        pedir('PATCH', `/api/prestamos/${prestamo.id}`, 'encargado', { fechaPrevista: nueva }),
        pedir('DELETE', `/api/prestamos/${prestamo.id}`, 'administrador', { motivo: 'Error' }),
      ]);
      sinError5xx(correccion, eliminacion);
      assert.ok([200, 404].includes(correccion.estado), JSON.stringify(correccion.cuerpo));
      assert.ok([200, 404].includes(eliminacion.estado), JSON.stringify(eliminacion.cuerpo));
      // Un préstamo abierto solo puede desaparecer por la eliminación: alguna de las dos gana.
      assert.equal(eliminacion.estado, 200, JSON.stringify(eliminacion.cuerpo));

      const { rows } = await pool.query(`select 1 from prestamo where id = $1`, [prestamo.id]);
      assert.equal(rows.length, 0, 'el préstamo eliminado no puede seguir existiendo');
      assert.equal(await contarAuditoria('eliminar_prestamo', 'registro_id', prestamo.id), 1);
      // La corrección guarda y responde en una sola sentencia: 200 si llegó antes que la
      // eliminación (y quedó anotada), 404 si llegó después (y entonces no cambió nada).
      assert.equal(
        await contarAuditoria('corregir_fecha', 'registro_id', prestamo.id),
        correccion.estado === 200 ? 1 : 0,
      );
    }
  });

  // La carrera de arriba casi nunca cae en el momento exacto; aquí se fuerza: la eliminación se
  // cuela justo después de la primera consulta que hace la corrección.
  test('corregir responde con lo que corrigió aunque se elimine justo después', async () => {
    const prestamo = await prestar();
    const nueva = dia(14);
    let consultas = 0;
    const conEliminacionEnMedio: ConsultaBd = {
      async query<Fila extends pg.QueryResultRow>(texto: string, valores?: unknown[]) {
        const resultado = await pool.query<Fila>(texto, valores);
        if (++consultas === 1) {
          await eliminarPrestamo(pool, prestamo.id, 'Error', usuarios.administrador);
        }
        return resultado;
      },
    };

    const correccion = await corregirPrestamo(
      conEliminacionEnMedio,
      prestamo.id,
      { fechaPrevista: nueva, motivo: null },
      usuarios.encargado,
    );

    assert.ok('prestamo' in correccion, JSON.stringify(correccion));
    assert.equal(correccion.prestamo.fechaPrevista, nueva);
  });

  test('devolver y eliminar a la vez: gana una y la otra recibe 404 o 409, sin 5xx', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const prestamo = await prestar();
      const [devolucion, eliminacion] = await Promise.all([
        pedir('POST', `/api/prestamos/${prestamo.id}/devolucion`, 'encargado', {
          fechaDevolucion: dia(0),
        }),
        pedir('DELETE', `/api/prestamos/${prestamo.id}`, 'administrador', { motivo: 'Error' }),
      ]);
      sinError5xx(devolucion, eliminacion);
      // Exactamente una de las dos se lleva el préstamo abierto; la otra ya lo encuentra cambiado.
      const ganaLaDevolucion = devolucion.estado === 200;
      const ganaLaEliminacion = eliminacion.estado === 200;
      assert.notEqual(
        ganaLaDevolucion,
        ganaLaEliminacion,
        `${devolucion.estado} y ${eliminacion.estado}`,
      );
      if (ganaLaDevolucion) assert.ok([404, 409].includes(eliminacion.estado));
      else assert.ok([404, 409].includes(devolucion.estado));

      const { rows } = await pool.query<{ devuelto: boolean }>(
        `select fecha_devolucion is not null as devuelto from prestamo where id = $1`,
        [prestamo.id],
      );
      assert.equal(rows.length, ganaLaDevolucion ? 1 : 0);
      if (ganaLaDevolucion) assert.equal(rows[0].devuelto, true);
      assert.equal(
        await contarAuditoria('eliminar_prestamo', 'registro_id', prestamo.id),
        ganaLaEliminacion ? 1 : 0,
      );
    }
  });

  test('revisar y devolver a la vez: ninguna da error y la lista no muestra lo devuelto', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const prestamo = await prestar(true);
      const [devolucion, corrida] = await Promise.all([
        pedir('POST', `/api/prestamos/${prestamo.id}/devolucion`, 'encargado', {
          fechaDevolucion: dia(0),
        }),
        revisar(pool),
      ]);
      ejecuciones.push(corrida.ejecucionId);
      // `revisar` mira TODA la base: si otro archivo de pruebas deja un préstamo vencido justo ahora,
      // esta corrida también lo cuenta. Por eso NO se afirma nada sobre `avisosCreados` ni los conteos.
      sinError5xx(devolucion);
      assert.equal(devolucion.estado, 200, JSON.stringify(devolucion.cuerpo));

      // Lo que se exige es lo que ve la gente (la lista no cuenta lo devuelto, gane quien gane) y que
      // ninguna de las dos falle. Lo que quede en la base NO se exige: por una carrera rara y
      // conocida puede quedar un aviso viejo abierto de algo ya devuelto, y la lista lo esconde.
      const lista = await pedir('GET', '/api/avisos', 'administrador');
      assert.equal(lista.estado, 200);
      const avisos = (lista.cuerpo as { avisos: Array<{ prestamo?: { id: number } }> }).avisos;
      assert.equal(
        avisos.some((a) => a.prestamo?.id === prestamo.id),
        false,
        `el préstamo ${prestamo.id} devuelto sigue en la lista de avisos`,
      );
    }
  });

  test('mantenimiento y baja a la vez: el equipo termina de baja y coherente', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await crearEquipo();
      const [mantenimiento, baja] = await Promise.all([
        pedir('POST', `/api/equipos/${equipoId}/mantenimiento`, 'encargado', {
          fecha: dia(0),
          descripcion: 'Limpieza',
        }),
        pedir('POST', `/api/equipos/${equipoId}/baja`, 'administrador', { motivo: 'Obsoleto' }),
      ]);
      sinError5xx(mantenimiento, baja);
      assert.equal(baja.estado, 200, JSON.stringify(baja.cuerpo));
      assert.ok(
        [201, 409, 422].includes(mantenimiento.estado),
        JSON.stringify(mantenimiento.cuerpo),
      );

      const { rows } = await pool.query<{ estado: EstadoEquipo; servicios: number }>(
        `select estado, (select count(*)::int from mantenimiento m where m.equipo_id = e.id) as servicios
           from equipo e where id = $1`,
        [equipoId],
      );
      asertarEstado(
        rows[0].estado,
        EstadoEquipo.DE_BAJA,
        'registrar un mantenimiento no revive un equipo de baja',
      );
      // Lo que dijo 201 quedó guardado; lo que no, no.
      assert.equal(rows[0].servicios, mantenimiento.estado === 201 ? 1 : 0);
    }
  });
});
