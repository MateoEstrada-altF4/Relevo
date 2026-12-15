import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba, TIPO_DE_PRUEBA } from '../ayudas.ts';

const ETIQUETA = 'auditoria';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
const PREFIJO_SERIE = 'prueba-auditoria-';
const PREFIJO_PERSONA = 'Persona prueba auditoria';

interface Registro {
  id: number;
  accion: string;
  registroId: number;
  motivo: string | null;
  datos: Record<string, unknown>;
  creadoEn: string;
  usuario: { id: number; nombre: string };
}

interface Cuerpo {
  registros?: Registro[];
  total?: number;
  pagina?: number;
  paginas?: number;
  error?: string;
}

// El rastro de los cambios sensibles, solo para el administrador. Las pruebas filtran por el id del
// registro afectado (`registro`): la tabla es de todos y otros archivos de pruebas, que corren a la
// vez, también escriben en ella.
describe('GET /api/auditoria con la base de datos real', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  const cookies = {} as Record<Rol, string>;
  let administradorId = 0;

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
      if (rol === 'administrador') administradorId = cuenta.id;
      const r = await fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: cuenta.email, password: cuenta.password }),
      });
      assert.equal(r.status, 200);
      cookies[rol] = (r.headers.getSetCookie()[0] ?? '').split(';')[0];
    }
  });

  after(async () => {
    servidor.close();
    const equipos = `select id from equipo where numero_serie like '${PREFIJO_SERIE}%'`;
    await pool.query(`delete from prestamo where equipo_id in (${equipos})`);
    await pool.query(`delete from equipo where numero_serie like '${PREFIJO_SERIE}%'`);
    await pool.query(`delete from persona where nombre like '${PREFIJO_PERSONA}%'`);
    // Borrar las cuentas de prueba borra también su rastro en la auditoría.
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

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

  const consultar = (parametros: Record<string, string>, cookie = cookies.administrador) =>
    pedir('GET', `/api/auditoria?${new URLSearchParams(parametros)}`, cookie);

  // Un equipo de prueba (directo en la base) con un número alto que no choca con los reales.
  async function crearEquipo(): Promise<number> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into equipo (tipo_equipo_id, numero, numero_serie)
       values ((select id from tipo_equipo where nombre = $3), $1, $2) returning id`,
      [
        randomInt(100_000, 2_000_000_000),
        `${PREFIJO_SERIE}${randomUUID().slice(0, 8)}`,
        TIPO_DE_PRUEBA,
      ],
    );
    return rows[0].id;
  }

  // Que la fecha sea de ahora (con un margen: el reloj de la base y el de la prueba son el mismo
  // equipo, pero no se compara al milisegundo).
  const esReciente = (iso: string) => Math.abs(Date.now() - new Date(iso).getTime()) < 60_000;

  describe('permisos', () => {
    test('sin sesión 401; usuario y encargado 403; el administrador 200', async () => {
      assert.equal((await pedir('GET', '/api/auditoria')).estado, 401);
      assert.equal((await pedir('GET', '/api/auditoria', cookies.usuario)).estado, 403);
      assert.equal((await pedir('GET', '/api/auditoria', cookies.encargado)).estado, 403);
      assert.equal((await pedir('GET', '/api/auditoria', cookies.administrador)).estado, 200);
    });
  });

  describe('bajas y eliminaciones dejan usuario y fecha', () => {
    test('dar de baja un equipo: quién, cuándo, por qué y qué equipo', async () => {
      const id = await crearEquipo();
      const baja = await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, {
        motivo: 'Pantalla rota',
      });
      assert.equal(baja.estado, 200);

      const r = await consultar({ accion: 'baja_equipo', registro: String(id) });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo?.total, 1);
      const [registro] = r.cuerpo?.registros ?? [];
      assert.equal(registro.accion, 'baja_equipo');
      assert.equal(registro.registroId, id);
      assert.equal(registro.motivo, 'Pantalla rota');
      assert.deepEqual(registro.usuario, { id: administradorId, nombre: 'Cuenta de prueba' });
      assert.ok(esReciente(registro.creadoEn), registro.creadoEn);
      assert.match(String(registro.datos.numero_serie), /^prueba-auditoria-/);
      assert.equal(typeof registro.id, 'number');
    });

    test('eliminar un equipo sin historial: quién y cuándo (sin motivo)', async () => {
      const id = await crearEquipo();
      assert.equal(
        (await pedir('DELETE', `/api/equipos/${id}`, cookies.administrador)).estado,
        204,
      );

      const r = await consultar({ accion: 'eliminar_equipo', registro: String(id) });
      assert.equal(r.cuerpo?.total, 1);
      const [registro] = r.cuerpo?.registros ?? [];
      assert.equal(registro.motivo, null);
      assert.equal(registro.usuario.id, administradorId);
      assert.ok(esReciente(registro.creadoEn), registro.creadoEn);
    });

    test('eliminar un préstamo: quién, cuándo y el motivo', async () => {
      const equipoId = await crearEquipo();
      const hoy = new Date().toISOString().slice(0, 10);
      const alta = await pedir('POST', '/api/prestamos', cookies.encargado, {
        equipoId,
        persona: `${PREFIJO_PERSONA} ${randomUUID().slice(0, 8)}`,
        fechaSalida: hoy,
        fechaPrevista: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10),
      });
      assert.equal(alta.estado, 201);
      const prestamoId = (alta.cuerpo as unknown as { prestamo: { id: number } }).prestamo.id;
      const baja = await pedir('DELETE', `/api/prestamos/${prestamoId}`, cookies.encargado, {
        motivo: 'Se escogió el equipo equivocado',
      });
      assert.equal(baja.estado, 200);

      const r = await consultar({ accion: 'eliminar_prestamo', registro: String(prestamoId) });
      assert.equal(r.cuerpo?.total, 1);
      const [registro] = r.cuerpo?.registros ?? [];
      assert.equal(registro.motivo, 'Se escogió el equipo equivocado');
      // Lo hizo el encargado, no el administrador: la auditoría dice quién fue de verdad.
      assert.notEqual(registro.usuario.id, administradorId);
      assert.ok(esReciente(registro.creadoEn), registro.creadoEn);
    });
  });

  describe('filtros', () => {
    test('por acción y por registro se combinan; sin coincidencias, lista vacía', async () => {
      const id = await crearEquipo();
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, { motivo: 'Obsoleto' });

      const solo = await consultar({ registro: String(id) });
      assert.equal(solo.cuerpo?.total, 1);
      assert.equal(solo.cuerpo?.registros?.[0].accion, 'baja_equipo');

      const otraAccion = await consultar({ accion: 'eliminar_equipo', registro: String(id) });
      assert.deepEqual(otraAccion.cuerpo, { registros: [], total: 0, pagina: 1, paginas: 1 });

      const sinFiltro = await consultar({});
      assert.equal(sinFiltro.estado, 200);
      assert.ok((sinFiltro.cuerpo?.total ?? 0) >= 1);
    });

    test('un filtro de acción solo trae esa acción', async () => {
      const id = await crearEquipo();
      await pedir('POST', `/api/equipos/${id}/baja`, cookies.administrador, { motivo: 'Obsoleto' });
      const r = await consultar({ accion: 'baja_equipo' });
      assert.equal(r.estado, 200);
      assert.ok((r.cuerpo?.registros ?? []).length > 0);
      assert.ok((r.cuerpo?.registros ?? []).every((x) => x.accion === 'baja_equipo'));
    });

    test('datos inválidos dan 400', async () => {
      const casos: [Record<string, string>, string][] = [
        [{ accion: 'borrar_todo' }, 'La acción debe ser'],
        [{ registro: 'abc' }, 'El registro debe ser un número entero desde 1'],
        [{ registro: '0' }, 'El registro debe ser un número entero desde 1'],
        [{ registro: '99999999999' }, 'El registro debe ser un número entero desde 1'],
        [{ pagina: '0' }, 'La página debe ser un número entero desde 1'],
        [{ pagina: 'x' }, 'La página debe ser un número entero desde 1'],
      ];
      for (const [parametros, mensaje] of casos) {
        const r = await consultar(parametros);
        assert.equal(r.estado, 400, JSON.stringify(parametros));
        assert.ok(
          r.cuerpo?.error?.startsWith(mensaje),
          `${JSON.stringify(parametros)}: ${r.cuerpo?.error}`,
        );
      }
    });
  });

  describe('páginas y orden', () => {
    test('20 por página, lo más reciente primero, sin repetir y con la última si se pasa', async () => {
      // 45 filas del mismo registro: se aíslan de las de otras pruebas con el filtro `registro`.
      const registro = randomInt(1_500_000_000, 2_000_000_000);
      await pool.query(
        `insert into auditoria (usuario_id, accion, registro_id, datos)
         select $1, 'corregir_fecha', $2, jsonb_build_object('n', n) from generate_series(1, 45) n`,
        [administradorId, registro],
      );

      const primera = await consultar({ registro: String(registro) });
      assert.equal(primera.cuerpo?.total, 45);
      assert.equal(primera.cuerpo?.paginas, 3);
      assert.equal(primera.cuerpo?.pagina, 1);
      assert.equal(primera.cuerpo?.registros?.length, 20);

      const ids: number[] = [];
      for (const pagina of ['1', '2', '3']) {
        const r = await consultar({ registro: String(registro), pagina });
        ids.push(...(r.cuerpo?.registros ?? []).map((x) => x.id));
      }
      assert.equal(ids.length, 45);
      assert.equal(new Set(ids).size, 45, 'ningún registro se repite entre páginas');
      assert.deepEqual(
        ids,
        [...ids].sort((a, b) => b - a),
        'del más reciente al más antiguo',
      );

      // Una página que no existe devuelve la última (con 5 filas), igual que la lista de préstamos.
      const lejos = await consultar({ registro: String(registro), pagina: '999' });
      assert.equal(lejos.cuerpo?.pagina, 3);
      assert.equal(lejos.cuerpo?.registros?.length, 5);
    });
  });
});
