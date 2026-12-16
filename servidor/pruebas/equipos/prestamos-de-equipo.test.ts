import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { crearEquipo } from '../../src/equipos/datos.ts';
import { registrarPrestamo } from '../../src/prestamos/datos.ts';
import { TIPO_DE_PRUEBA, crearUsuarioDePrueba } from '../ayudas.ts';
import { servir } from '../ayudasHttp.ts';
import type { Cliente } from '../ayudasHttp.ts';
import { crearEsquemaAislado } from '../esquemaAislado.ts';
import type { EsquemaAislado } from '../esquemaAislado.ts';

interface Respuesta {
  prestamos: {
    id: number;
    persona: string;
    fechaSalida: string;
    fechaPrevista: string;
    fechaDevolucion: string | null;
    registradoPor: string;
    equipo: { id: number };
  }[];
  error?: string;
}

// Esquema propio: no hay que numerar los equipos con cuidado ni borrar nada al terminar.
describe('GET /api/equipos/:id/prestamos (quién lo ha tenido)', () => {
  let aislado: EsquemaAislado;
  let api: Cliente;
  const cookies = {} as Record<'administrador' | 'encargado' | 'usuario', string>;
  let usuarioId: number;

  before(async () => {
    aislado = await crearEsquemaAislado();
    api = await servir(aislado.pool);
    for (const rol of ['administrador', 'encargado', 'usuario'] as const) {
      const c = await crearUsuarioDePrueba(aislado.pool, 'ficha', { rol });
      cookies[rol] = await api.entrar(c.email, c.password);
      if (rol === 'encargado') usuarioId = c.id;
    }
  });
  after(async () => {
    api.cerrar();
    await aislado.borrar();
  });

  async function equipo(): Promise<number> {
    const r = await crearEquipo(aislado.pool, { tipo: TIPO_DE_PRUEBA });
    assert.ok('equipo' in r);
    return r.equipo.id;
  }

  async function prestar(equipoId: number, persona: string, salida: string, prevista: string) {
    const r = await registrarPrestamo(
      aislado.pool,
      { equipoId, persona, fechaSalida: salida, fechaPrevista: prevista, nota: null },
      usuarioId,
    );
    assert.ok('prestamo' in r, JSON.stringify(r));
    return r.prestamo.id;
  }

  async function devolver(id: number, fecha: string) {
    await aislado.pool.query(
      `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = $3 where id = $1`,
      [id, fecha, usuarioId],
    );
    await aislado.pool.query(
      `update equipo set estado = 'disponible' where id = (select equipo_id from prestamo where id = $1)`,
      [id],
    );
  }

  test('el encargado y el administrador ven los préstamos, el más reciente primero', async () => {
    const id = await equipo();
    const primero = await prestar(id, 'Marta Solís', '2026-09-12', '2026-09-30');
    await devolver(primero, '2026-09-30');
    const segundo = await prestar(id, 'Diego Ruiz', '2026-10-05', '2026-10-28');
    await devolver(segundo, '2026-10-28');
    await prestar(id, 'Ana Pérez', '2026-11-02', '2026-11-13');

    for (const rol of ['encargado', 'administrador'] as const) {
      const r = await api.pedir<Respuesta>('GET', `/api/equipos/${id}/prestamos`, {
        cookie: cookies[rol],
      });
      assert.equal(r.estado, 200, rol);
      assert.deepEqual(
        r.cuerpo.prestamos.map((p) => [p.persona, p.fechaSalida, p.fechaDevolucion]),
        [
          ['Ana Pérez', '2026-11-02', null],
          ['Diego Ruiz', '2026-10-05', '2026-10-28'],
          ['Marta Solís', '2026-09-12', '2026-09-30'],
        ],
        rol,
      );
      assert.ok(r.cuerpo.prestamos.every((p) => p.equipo.id === id && p.registradoPor !== ''));
    }
  });

  test('solo trae los préstamos de ESE equipo', async () => {
    const uno = await equipo();
    const otro = await equipo();
    await prestar(uno, 'Persona del uno', '2026-11-01', '2026-11-10');
    await prestar(otro, 'Persona del otro', '2026-11-01', '2026-11-10');
    const r = await api.pedir<Respuesta>('GET', `/api/equipos/${uno}/prestamos`, {
      cookie: cookies.encargado,
    });
    assert.deepEqual(
      r.cuerpo.prestamos.map((p) => p.persona),
      ['Persona del uno'],
    );
  });

  test('un equipo que nunca se prestó da una lista vacía', async () => {
    const id = await equipo();
    const r = await api.pedir<Respuesta>('GET', `/api/equipos/${id}/prestamos`, {
      cookie: cookies.administrador,
    });
    assert.equal(r.estado, 200);
    assert.deepEqual(r.cuerpo.prestamos, []);
  });

  test('un equipo que no existe, o un id que no es número: 404', async () => {
    for (const id of ['999999999', 'abc', '0']) {
      const r = await api.pedir('GET', `/api/equipos/${id}/prestamos`, {
        cookie: cookies.encargado,
      });
      assert.equal(r.estado, 404, id);
    }
  });

  test('sin sesión 401; el usuario 403 aunque el equipo exista', async () => {
    const id = await equipo();
    assert.equal((await api.pedir('GET', `/api/equipos/${id}/prestamos`)).estado, 401);
    const r = await api.pedir('GET', `/api/equipos/${id}/prestamos`, { cookie: cookies.usuario });
    assert.equal(r.estado, 403);
  });
});
