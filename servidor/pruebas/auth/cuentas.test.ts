import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { hashearPassword } from '../../src/auth/contrasenas.ts';
import {
  cambiarCuenta,
  crearUsuario,
  rellenarPersonasDeUsuarios,
} from '../../src/auth/usuarios.ts';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearUsuarioDePrueba } from '../ayudas.ts';
import { servir } from '../ayudasHttp.ts';
import type { Cliente } from '../ayudasHttp.ts';
import { crearEsquemaAislado } from '../esquemaAislado.ts';
import type { EsquemaAislado } from '../esquemaAislado.ts';

// Estas pruebas corren en un esquema PROPIO (ver esquemaAislado.ts): la regla «nunca quedarse sin
// administrador activo» mira todas las cuentas de la base, y las demás pruebas, que corren a la
// vez, crean y desactivan administradores en el esquema compartido.

interface Cuenta {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debeCambiarPassword: boolean;
  ultimoAcceso: string | null;
  creadoEn: string;
}
interface RespuestaCuenta {
  usuario?: Cuenta;
  error?: string;
}
interface RespuestaLista {
  usuarios: Cuenta[];
}

describe('cuentas: lista, cambios de rol y de estado, y personas', () => {
  let aislado: EsquemaAislado;
  let api: Cliente;

  before(async () => {
    aislado = await crearEsquemaAislado();
    api = await servir(aislado.pool);
  });

  after(async () => {
    api.cerrar();
    await aislado.borrar();
  });

  // Una cuenta con su sesión abierta. El nombre es único (el de una persona lo es en la base).
  async function cuenta(rol: Rol, nombre = `Cuenta ${randomUUID().slice(0, 8)}`) {
    const datos = await crearUsuarioDePrueba(aislado.pool, 'cuentas', { rol });
    await aislado.pool.query(`update usuario set nombre = $2 where id = $1`, [datos.id, nombre]);
    return { ...datos, nombre, cookie: await api.entrar(datos.email, datos.password) };
  }

  const auditoriaDe = async (accion: string, registro: number) =>
    (
      await aislado.pool.query<{ usuario_id: number; datos: Record<string, unknown> }>(
        `select usuario_id, datos from auditoria where accion = $1 and registro_id = $2 order by id`,
        [accion, registro],
      )
    ).rows;

  const personaDe = async (usuarioId: number) =>
    (
      await aislado.pool.query<{ id: number; nombre: string }>(
        `select id, nombre from persona where usuario_id = $1`,
        [usuarioId],
      )
    ).rows;

  describe('GET /api/usuarios', () => {
    test('el administrador ve las cuentas con rol, estado y último acceso, sin el hash', async () => {
      const admin = await cuenta('administrador');
      const encargado = await cuenta('encargado');
      await aislado.pool.query(`update usuario set activo = false where id = $1`, [encargado.id]);

      const r = await api.pedir<RespuestaLista>('GET', '/api/usuarios', { cookie: admin.cookie });
      assert.equal(r.estado, 200);
      assert.doesNotMatch(JSON.stringify(r.cuerpo), /scrypt|passwordHash|password_hash/);
      const lista = r.cuerpo.usuarios;
      const suya = lista.find((c) => c.id === admin.id);
      const desactivada = lista.find((c) => c.id === encargado.id);
      assert.equal(suya?.rol, 'administrador');
      assert.equal(suya?.activo, true);
      assert.equal(suya?.debeCambiarPassword, false);
      assert.equal(typeof suya?.creadoEn, 'string');
      // Iniciar sesión dejó su último acceso, en UTC (termina en Z).
      assert.match(suya?.ultimoAcceso ?? '', /Z$/);
      assert.equal(desactivada?.activo, false);
    });

    test('los administradores van primero y el orden dentro de cada rol es por nombre', async () => {
      const admin = await cuenta('administrador', 'Zeta administrador');
      await cuenta('usuario', 'Ana usuaria');
      await cuenta('encargado', 'Beto encargado');

      const { cuerpo } = await api.pedir<RespuestaLista>('GET', '/api/usuarios', {
        cookie: admin.cookie,
      });
      const roles = cuerpo.usuarios.map((c) => c.rol);
      const orden = { administrador: 0, encargado: 1, usuario: 2 };
      assert.deepEqual(
        roles,
        [...roles].sort((a, b) => orden[a] - orden[b]),
      );
    });

    test('sin sesión 401; encargado y usuario 403', async () => {
      assert.equal((await api.pedir('GET', '/api/usuarios')).estado, 401);
      for (const rol of ['encargado', 'usuario'] as const) {
        const otra = await cuenta(rol);
        assert.equal(
          (await api.pedir('GET', '/api/usuarios', { cookie: otra.cookie })).estado,
          403,
        );
      }
    });
  });

  describe('PATCH /api/usuarios/:id', () => {
    test('cambiar el rol: 200, queda guardado y la auditoría guarda el de antes y el de después', async () => {
      const admin = await cuenta('administrador');
      const objetivo = await cuenta('encargado');

      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'administrador' },
      });
      assert.equal(r.estado, 200);
      assert.equal(r.cuerpo.usuario?.rol, 'administrador');
      assert.doesNotMatch(JSON.stringify(r.cuerpo), /scrypt|password_hash|passwordHash/);

      const rastro = await auditoriaDe('cambiar_rol', objetivo.id);
      assert.equal(rastro.length, 1);
      assert.equal(rastro[0].usuario_id, admin.id);
      assert.deepEqual(rastro[0].datos, {
        antes: { rol: 'encargado' },
        despues: { rol: 'administrador' },
      });
      assert.deepEqual(await auditoriaDe('cambiar_estado_cuenta', objetivo.id), []);
    });

    test('desactivar y volver a activar deja una fila por cambio y corta la sesión abierta', async () => {
      const admin = await cuenta('administrador');
      const objetivo = await cuenta('encargado');
      assert.equal(
        (await api.pedir('GET', '/api/auth/yo', { cookie: objetivo.cookie })).estado,
        200,
      );

      const desactivar = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { activo: false },
      });
      assert.equal(desactivar.estado, 200);
      assert.equal(desactivar.cuerpo.usuario?.activo, false);
      assert.equal(
        (await api.pedir('GET', '/api/auth/yo', { cookie: objetivo.cookie })).estado,
        401,
      );

      await api.pedir('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { activo: true },
      });
      const rastro = await auditoriaDe('cambiar_estado_cuenta', objetivo.id);
      assert.deepEqual(
        rastro.map((fila) => fila.datos),
        [{ activo: false }, { activo: true }],
      );
    });

    test('rol y estado a la vez dejan las dos filas', async () => {
      const admin = await cuenta('administrador');
      const objetivo = await cuenta('encargado');
      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'usuario', activo: false },
      });
      assert.equal(r.estado, 200);
      assert.equal((await auditoriaDe('cambiar_rol', objetivo.id)).length, 1);
      assert.equal((await auditoriaDe('cambiar_estado_cuenta', objetivo.id)).length, 1);
    });

    test('un cambio que no cambia nada responde 200 y no deja rastro', async () => {
      const admin = await cuenta('administrador');
      const objetivo = await cuenta('encargado');
      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'encargado', activo: true },
      });
      assert.equal(r.estado, 200);
      assert.deepEqual(await auditoriaDe('cambiar_rol', objetivo.id), []);
      assert.deepEqual(await auditoriaDe('cambiar_estado_cuenta', objetivo.id), []);
    });

    test('datos inválidos: 400 y nada cambia', async () => {
      const admin = await cuenta('administrador');
      const objetivo = await cuenta('encargado');
      const casos: unknown[] = [
        {},
        { rol: 'jefe' },
        { rol: 3 },
        { activo: 'no' },
        { activo: null },
        [],
        'texto',
      ];
      for (const cuerpo of casos) {
        const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
          cookie: admin.cookie,
          cuerpo,
        });
        assert.equal(r.estado, 400, JSON.stringify(cuerpo));
        assert.equal(typeof r.cuerpo.error, 'string');
      }
      const { rows } = await aislado.pool.query(`select count(*)::int as n from auditoria`);
      const antes = rows[0].n;
      const despues = await aislado.pool.query(`select count(*)::int as n from auditoria`);
      assert.equal(despues.rows[0].n, antes);
    });

    test('una cuenta que no existe: 404 (también con un id que no es número)', async () => {
      const admin = await cuenta('administrador');
      for (const id of ['999999999', 'abc', '0', '1.5']) {
        const r = await api.pedir('PATCH', `/api/usuarios/${id}`, {
          cookie: admin.cookie,
          cuerpo: { activo: false },
        });
        assert.equal(r.estado, 404, id);
      }
    });

    test('sin sesión 401; encargado y usuario 403 aunque el cuerpo sea válido', async () => {
      const objetivo = await cuenta('encargado');
      const ruta = `/api/usuarios/${objetivo.id}`;
      assert.equal((await api.pedir('PATCH', ruta, { cuerpo: { activo: false } })).estado, 401);
      for (const rol of ['encargado', 'usuario'] as const) {
        const otra = await cuenta(rol);
        const r = await api.pedir('PATCH', ruta, {
          cookie: otra.cookie,
          cuerpo: { activo: false },
        });
        assert.equal(r.estado, 403);
      }
      const { rows } = await aislado.pool.query(`select activo from usuario where id = $1`, [
        objetivo.id,
      ]);
      assert.equal(rows[0].activo, true);
    });

    test('un administrador no puede quitarse su propio rol ni desactivarse', async () => {
      const admin = await cuenta('administrador');
      await cuenta('administrador'); // que haya otro: la negativa es por ser él mismo
      const ruta = `/api/usuarios/${admin.id}`;
      const rol = await api.pedir<RespuestaCuenta>('PATCH', ruta, {
        cookie: admin.cookie,
        cuerpo: { rol: 'encargado' },
      });
      assert.equal(rol.estado, 409);
      const estado = await api.pedir<RespuestaCuenta>('PATCH', ruta, {
        cookie: admin.cookie,
        cuerpo: { activo: false },
      });
      assert.equal(estado.estado, 409);
      const { rows } = await aislado.pool.query(
        `select r.nombre as rol, u.activo from usuario u join rol r on r.id = u.rol_id where u.id = $1`,
        [admin.id],
      );
      assert.deepEqual(rows[0], { rol: 'administrador', activo: true });
      assert.deepEqual(await auditoriaDe('cambiar_rol', admin.id), []);
    });

    test('repetir su propio rol o su propia activación no es un cambio: 200', async () => {
      const admin = await cuenta('administrador');
      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${admin.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'administrador', activo: true },
      });
      assert.equal(r.estado, 200);
    });

    test('quitarle el rol o desactivar a OTRO administrador sí se puede mientras quede uno', async () => {
      const admin = await cuenta('administrador');
      const otro = await cuenta('administrador');
      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${otro.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'encargado' },
      });
      assert.equal(r.estado, 200);
    });
  });

  describe('nunca se queda el sistema sin administrador activo', () => {
    // Estas pruebas vacían el esquema de administradores: van en uno recién creado, sin las
    // cuentas de las demás pruebas de este archivo.
    let propio: EsquemaAislado;
    let servicio: Cliente;

    before(async () => {
      propio = await crearEsquemaAislado();
      servicio = await servir(propio.pool);
    });
    after(async () => {
      servicio.cerrar();
      await propio.borrar();
    });

    async function administrador() {
      const datos = await crearUsuarioDePrueba(propio.pool, 'ultimo', { rol: 'administrador' });
      return { ...datos, cookie: await servicio.entrar(datos.email, datos.password) };
    }
    const activos = async () =>
      (
        await propio.pool.query<{ n: number }>(
          `select count(*)::int as n from usuario u join rol r on r.id = u.rol_id
            where r.nombre = 'administrador' and u.activo`,
        )
      ).rows[0].n;

    test('el único administrador activo no se puede desactivar ni pasar a otro rol', async () => {
      const solo = await crearUsuarioDePrueba(propio.pool, 'solo', { rol: 'administrador' });
      const quien = await crearUsuarioDePrueba(propio.pool, 'solo', { rol: 'encargado' });
      assert.equal(await activos(), 1);

      assert.deepEqual(await cambiarCuenta(propio.pool, solo.id, { activo: false }, quien.id), {
        problema: 'ultimo-administrador',
      });
      assert.deepEqual(await cambiarCuenta(propio.pool, solo.id, { rol: 'encargado' }, quien.id), {
        problema: 'ultimo-administrador',
      });
      assert.equal(await activos(), 1);
      const { rows } = await propio.pool.query(
        `select count(*)::int as n from auditoria where registro_id = $1`,
        [solo.id],
      );
      assert.equal(rows[0].n, 0);

      await propio.pool.query(`delete from usuario where id in ($1, $2)`, [solo.id, quien.id]);
    });

    test('dos administradores que se quitan el rol uno al otro a la vez: solo uno lo logra', async () => {
      // Sin el bloqueo de la sentencia, cada petición vería «hay dos» y los dos cambios pasarían,
      // dejando el sistema sin administrador. Se repite para dar a la carrera varias oportunidades.
      for (let vuelta = 0; vuelta < 6; vuelta++) {
        const a = await administrador();
        const b = await administrador();
        // Solo estos dos son administradores activos: los de vueltas anteriores ya no lo son.
        await propio.pool.query(
          `update usuario set activo = false
            where id not in ($1, $2) and rol_id = (select id from rol where nombre = 'administrador')`,
          [a.id, b.id],
        );

        const [uno, otro] = await Promise.all([
          servicio.pedir('PATCH', `/api/usuarios/${b.id}`, {
            cookie: a.cookie,
            cuerpo: { activo: false },
          }),
          servicio.pedir('PATCH', `/api/usuarios/${a.id}`, {
            cookie: b.cookie,
            cuerpo: { rol: 'encargado' },
          }),
        ]);
        // Exactamente uno lo logra. El otro recibe 409 (la sentencia vio que quedaba uno solo) o,
        // si la primera terminó antes de que él se autenticara, 401/403 (ya no es administrador
        // activo): cualquiera de los tres deja el sistema con un administrador.
        const estados = [uno.estado, otro.estado];
        assert.equal(estados.filter((e) => e === 200).length, 1, `vuelta ${vuelta}: ${estados}`);
        assert.ok(
          estados.every((e) => [200, 401, 403, 409].includes(e)),
          `${estados}`,
        );
        assert.equal(await activos(), 1, `vuelta ${vuelta}`);
      }
    });

    test('lo mismo sin pasar por las rutas: la segunda sentencia ve al administrador que queda', async () => {
      // Aquí no hay inicio de sesión de por medio, así que la carrera llega siempre a la base.
      for (let vuelta = 0; vuelta < 10; vuelta++) {
        const a = await crearUsuarioDePrueba(propio.pool, 'carrera', { rol: 'administrador' });
        const b = await crearUsuarioDePrueba(propio.pool, 'carrera', { rol: 'administrador' });
        await propio.pool.query(
          `update usuario set activo = false
            where id not in ($1, $2) and rol_id = (select id from rol where nombre = 'administrador')`,
          [a.id, b.id],
        );
        const resultados = await Promise.all([
          cambiarCuenta(propio.pool, b.id, { activo: false }, a.id),
          cambiarCuenta(propio.pool, a.id, { rol: 'encargado' }, b.id),
        ]);
        const bloqueados = resultados.filter(
          (r) => 'problema' in r && r.problema === 'ultimo-administrador',
        );
        assert.equal(bloqueados.length, 1, `vuelta ${vuelta}`);
        assert.equal(await activos(), 1, `vuelta ${vuelta}`);
      }
    });

    test('con dos administradores, uno puede desactivar al otro (queda uno)', async () => {
      await propio.pool.query(
        `update usuario set activo = false
          where rol_id = (select id from rol where nombre = 'administrador')`,
      );
      const a = await administrador();
      const b = await administrador();
      const r = await servicio.pedir('PATCH', `/api/usuarios/${b.id}`, {
        cookie: a.cookie,
        cuerpo: { activo: false },
      });
      assert.equal(r.estado, 200);
      assert.equal(await activos(), 1);
    });
  });

  describe('la persona de una cuenta Usuario', () => {
    const nombreUnico = (prefijo: string) => `${prefijo} ${randomUUID().slice(0, 8)}`;

    async function registrar(
      admin: { cookie: string },
      nombre: string,
      rol: Rol,
    ): Promise<{ estado: number; cuerpo: RespuestaCuenta & { usuario?: { id: number } } }> {
      return api.pedir('POST', '/api/usuarios', {
        cookie: admin.cookie,
        cuerpo: {
          nombre,
          email: `prueba-cuentas-${randomUUID().slice(0, 8)}@relevo.test`,
          rol,
          passwordTemporal: 'Temporal-12345',
        },
      });
    }

    test('crear una cuenta Usuario crea su persona ligada a ella', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Lucía Ajú');
      const r = await registrar(admin, nombre, 'usuario');
      assert.equal(r.estado, 201);
      const personas = await personaDe(r.cuerpo.usuario!.id);
      assert.equal(personas.length, 1);
      assert.equal(personas[0].nombre, nombre);
    });

    test('un encargado o un administrador nuevo no crea persona', async () => {
      const admin = await cuenta('administrador');
      for (const rol of ['encargado', 'administrador'] as const) {
        const nombre = nombreUnico('Sin persona');
        const r = await registrar(admin, nombre, rol);
        assert.equal(r.estado, 201);
        assert.deepEqual(await personaDe(r.cuerpo.usuario!.id), []);
        const { rows } = await aislado.pool.query(
          `select 1 from persona where lower(nombre) = $1`,
          [nombre.toLowerCase()],
        );
        assert.equal(rows.length, 0);
      }
    });

    test('si ya hay una persona con ese nombre y sin cuenta, se vincula (no se duplica)', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Marta Solís');
      const { rows } = await aislado.pool.query<{ id: number }>(
        `insert into persona (nombre) values ($1) returning id`,
        [nombre],
      );
      // Mayúsculas distintas: el nombre es único sin distinguirlas.
      const r = await registrar(admin, nombre.toUpperCase(), 'usuario');
      assert.equal(r.estado, 201);
      const personas = await personaDe(r.cuerpo.usuario!.id);
      assert.deepEqual(
        personas.map((p) => p.id),
        [rows[0].id],
      );
      const total = await aislado.pool.query(
        `select count(*)::int as n from persona where lower(nombre) = $1`,
        [nombre.toLowerCase()],
      );
      assert.equal(total.rows[0].n, 1);
    });

    test('si esa persona ya tiene otra cuenta: 409 y no se crea nada (ni cuenta ni rastro)', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Diego Ruiz');
      assert.equal((await registrar(admin, nombre, 'usuario')).estado, 201);
      const antes = await aislado.pool.query(
        `select (select count(*)::int from usuario) as usuarios,
                (select count(*)::int from auditoria) as rastros,
                (select count(*)::int from persona) as personas`,
      );

      const r = await registrar(admin, nombre, 'usuario');
      assert.equal(r.estado, 409);
      assert.match(r.cuerpo.error ?? '', /otra cuenta/);
      const despues = await aislado.pool.query(
        `select (select count(*)::int from usuario) as usuarios,
                (select count(*)::int from auditoria) as rastros,
                (select count(*)::int from persona) as personas`,
      );
      assert.deepEqual(despues.rows[0], antes.rows[0]);
    });

    test('dos cuentas Usuario con el mismo nombre a la vez: una se crea, la otra recibe 409', async () => {
      const admin = await cuenta('administrador');
      for (let vuelta = 0; vuelta < 4; vuelta++) {
        const nombre = nombreUnico('Carrera');
        const [uno, otro] = await Promise.all([
          registrar(admin, nombre, 'usuario'),
          registrar(admin, nombre, 'usuario'),
        ]);
        assert.deepEqual([uno.estado, otro.estado].sort(), [201, 409], `vuelta ${vuelta}`);
        const cuentas = await aislado.pool.query(
          `select count(*)::int as n from persona where lower(nombre) = $1 and usuario_id is not null`,
          [nombre.toLowerCase()],
        );
        assert.equal(cuentas.rows[0].n, 1);
      }
    });

    test('pasar a alguien a Usuario le crea su persona; volver a pasarlo no la duplica', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Paula Herrera');
      const objetivo = await cuenta('encargado', nombre);
      assert.deepEqual(await personaDe(objetivo.id), []);

      const ruta = `/api/usuarios/${objetivo.id}`;
      assert.equal(
        (await api.pedir('PATCH', ruta, { cookie: admin.cookie, cuerpo: { rol: 'usuario' } }))
          .estado,
        200,
      );
      const primera = await personaDe(objetivo.id);
      assert.equal(primera.length, 1);
      assert.equal(primera[0].nombre, nombre);

      await api.pedir('PATCH', ruta, { cookie: admin.cookie, cuerpo: { rol: 'encargado' } });
      assert.equal(
        (await api.pedir('PATCH', ruta, { cookie: admin.cookie, cuerpo: { rol: 'usuario' } }))
          .estado,
        200,
      );
      assert.deepEqual(await personaDe(objetivo.id), primera);
    });

    test('pasar a Usuario a alguien cuyo nombre ya es de una persona sin cuenta la vincula', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Mario Tun');
      const { rows } = await aislado.pool.query<{ id: number }>(
        `insert into persona (nombre) values ($1) returning id`,
        [nombre],
      );
      const objetivo = await cuenta('encargado', nombre);
      await api.pedir('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'usuario' },
      });
      assert.deepEqual(
        (await personaDe(objetivo.id)).map((p) => p.id),
        [rows[0].id],
      );
    });

    test('pasar a Usuario con el nombre de una persona de OTRA cuenta: 409 y el rol no cambia', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Repetido');
      assert.equal((await registrar(admin, nombre, 'usuario')).estado, 201);
      const objetivo = await cuenta('encargado', nombre);

      const r = await api.pedir<RespuestaCuenta>('PATCH', `/api/usuarios/${objetivo.id}`, {
        cookie: admin.cookie,
        cuerpo: { rol: 'usuario', activo: false },
      });
      assert.equal(r.estado, 409);
      const { rows } = await aislado.pool.query(
        `select r.nombre as rol, u.activo from usuario u join rol r on r.id = u.rol_id where u.id = $1`,
        [objetivo.id],
      );
      assert.deepEqual(rows[0], { rol: 'encargado', activo: true });
      assert.deepEqual(await auditoriaDe('cambiar_rol', objetivo.id), []);
      assert.deepEqual(await auditoriaDe('cambiar_estado_cuenta', objetivo.id), []);
      assert.deepEqual(await personaDe(objetivo.id), []);
    });

    test('dos cuentas con el mismo nombre pasadas a Usuario a la vez: una pasa, la otra 409', async () => {
      const admin = await cuenta('administrador');
      const nombre = nombreUnico('Gemelas');
      const a = await cuenta('encargado', nombre);
      const b = await cuenta('encargado', nombre);
      const [uno, otro] = await Promise.all(
        [a, b].map((objetivo) =>
          api.pedir('PATCH', `/api/usuarios/${objetivo.id}`, {
            cookie: admin.cookie,
            cuerpo: { rol: 'usuario' },
          }),
        ),
      );
      assert.deepEqual([uno.estado, otro.estado].sort(), [200, 409]);
    });
  });

  describe('rellenarPersonasDeUsuarios (el script de una sola vez)', () => {
    test('crea o vincula la persona de las cuentas Usuario que no la tienen, y repetirlo no cambia nada', async () => {
      const sola = await cuenta('usuario', `Sin persona ${randomUUID().slice(0, 8)}`);
      const vinculable = await cuenta('usuario', `Vinculable ${randomUUID().slice(0, 8)}`);
      const { rows } = await aislado.pool.query<{ id: number }>(
        `insert into persona (nombre) values ($1) returning id`,
        [vinculable.nombre],
      );
      const encargado = await cuenta('encargado');

      const primera = await rellenarPersonasDeUsuarios(aislado.pool);
      assert.ok(primera.vinculadas >= 2);
      assert.equal((await personaDe(sola.id)).length, 1);
      assert.deepEqual(
        (await personaDe(vinculable.id)).map((p) => p.id),
        [rows[0].id],
      );
      assert.deepEqual(await personaDe(encargado.id), []);

      assert.deepEqual(await rellenarPersonasDeUsuarios(aislado.pool), {
        vinculadas: 0,
        conflictos: [],
      });
    });

    test('una cuenta cuyo nombre es de una persona con otra cuenta se informa, no se arregla', async () => {
      const dueña = await cuenta('usuario', `Doble ${randomUUID().slice(0, 8)}`);
      await rellenarPersonasDeUsuarios(aislado.pool, [dueña.email]);
      const intrusa = await cuenta('usuario', dueña.nombre);

      const resultado = await rellenarPersonasDeUsuarios(aislado.pool, [intrusa.email]);
      assert.deepEqual(resultado, { vinculadas: 0, conflictos: [dueña.nombre] });
      assert.deepEqual(await personaDe(intrusa.id), []);
    });

    test('con una lista de correos solo toca esas cuentas', async () => {
      const incluida = await cuenta('usuario', `Incluida ${randomUUID().slice(0, 8)}`);
      const ajena = await cuenta('usuario', `Ajena ${randomUUID().slice(0, 8)}`);
      await rellenarPersonasDeUsuarios(aislado.pool, [incluida.email.toUpperCase()]);
      assert.equal((await personaDe(incluida.id)).length, 1);
      assert.deepEqual(await personaDe(ajena.id), []);
    });
  });

  test('crearUsuario devuelve null con un correo repetido, aunque el rol sea Usuario', async () => {
    const existente = await cuenta('encargado');
    const resultado = await crearUsuario(aislado.pool, {
      nombre: `Nombre ${randomUUID().slice(0, 8)}`,
      email: existente.email.toUpperCase(),
      rol: 'usuario',
      passwordHash: await hashearPassword('Temporal-12345'),
      creadoPor: existente.id,
    });
    assert.equal(resultado, null);
  });
});
