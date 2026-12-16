import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import type pg from 'pg';
import type { Rol } from '../../src/auth/usuarios.ts';
import { crearApp } from '../../src/app.ts';
import { crearPool } from '../../src/bd.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba } from '../ayudas.ts';

const ETIQUETA = 'matriz';
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };
// Un id que no existe: con él las rutas con `:id` contestan 404 (o 400) a quien sí tiene permiso.
const ID_QUE_NO_EXISTE = '999999999';

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
// Quién puede entrar: nadie hace falta (pública), cualquier cuenta con sesión, el encargado y el
// administrador (staff), solo el administrador o solo el rol usuario (lo suyo: pedir y ver sus
// préstamos).
type Minimo = 'publica' | 'sesion' | 'staff' | 'administrador' | 'usuario';

interface RutaDeLaApi {
  metodo: Metodo;
  ruta: string;
  minimo: Minimo;
  // La ruta hace algo real aunque se llame con un id falso (la revisión corre de verdad): a quien
  // sí tiene permiso no se le llama, solo se comprueba que a los demás se les cierre la puerta.
  noEjecutar?: boolean;
  // Una cuenta con la contraseña temporal pendiente sí puede llamarla.
  conPasswordTemporal?: boolean;
}

// LA tabla de permisos de la API. Si se añade una ruta y no se anota aquí, la prueba «cubre todas
// las rutas» falla: así no se cuela una sin candado.
const RUTAS: RutaDeLaApi[] = [
  { metodo: 'GET', ruta: '/api/salud', minimo: 'publica' },
  { metodo: 'POST', ruta: '/api/auth/login', minimo: 'publica' },
  { metodo: 'POST', ruta: '/api/auth/logout', minimo: 'publica' },
  { metodo: 'GET', ruta: '/api/auth/yo', minimo: 'sesion', conPasswordTemporal: true },
  {
    metodo: 'POST',
    ruta: '/api/auth/cambiar-password',
    minimo: 'sesion',
    conPasswordTemporal: true,
  },
  { metodo: 'GET', ruta: '/api/usuarios', minimo: 'administrador' },
  { metodo: 'POST', ruta: '/api/usuarios', minimo: 'administrador' },
  { metodo: 'PATCH', ruta: '/api/usuarios/:id', minimo: 'administrador' },
  { metodo: 'GET', ruta: '/api/auditoria', minimo: 'administrador' },
  { metodo: 'GET', ruta: '/api/revision/ejecuciones', minimo: 'administrador' },
  { metodo: 'GET', ruta: '/api/configuracion/revision', minimo: 'administrador' },
  // Con el cuerpo vacío que manda esta prueba, el administrador recibe 400 y nada se guarda: la
  // configuración es una sola fila que comparten la revisión y las demás pruebas.
  { metodo: 'PUT', ruta: '/api/configuracion/revision', minimo: 'administrador' },
  { metodo: 'GET', ruta: '/api/avisos', minimo: 'staff' },
  // Aquí solo se comprueba que a los demás se les cierra la puerta (la revisión correría de verdad
  // sobre toda la base). Que el administrador SÍ entra lo prueba avisos.test.ts: «el administrador
  // los ve y ejecuta la revisión» y «revisar a mano».
  { metodo: 'POST', ruta: '/api/avisos/revision', minimo: 'administrador', noEjecutar: true },
  { metodo: 'GET', ruta: '/api/equipos/tipos', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/equipos/disponibles', minimo: 'sesion' },
  { metodo: 'GET', ruta: '/api/equipos', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/equipos/:id', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/equipos/:id/mantenimientos', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/equipos/:id/prestamos', minimo: 'staff' },
  { metodo: 'POST', ruta: '/api/equipos', minimo: 'administrador' },
  { metodo: 'PATCH', ruta: '/api/equipos/:id', minimo: 'administrador' },
  { metodo: 'DELETE', ruta: '/api/equipos/:id', minimo: 'administrador' },
  { metodo: 'POST', ruta: '/api/equipos/:id/baja', minimo: 'administrador' },
  { metodo: 'POST', ruta: '/api/equipos/:id/mantenimiento/envio', minimo: 'staff' },
  { metodo: 'POST', ruta: '/api/equipos/:id/mantenimiento', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/prestamos', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/prestamos/:id', minimo: 'staff' },
  { metodo: 'POST', ruta: '/api/prestamos', minimo: 'staff' },
  { metodo: 'PATCH', ruta: '/api/prestamos/:id', minimo: 'staff' },
  { metodo: 'POST', ruta: '/api/prestamos/:id/devolucion', minimo: 'staff' },
  { metodo: 'DELETE', ruta: '/api/prestamos/:id', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/personas', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/solicitudes', minimo: 'sesion' },
  { metodo: 'POST', ruta: '/api/solicitudes', minimo: 'usuario' },
  { metodo: 'POST', ruta: '/api/solicitudes/:id/aprobar', minimo: 'staff' },
  { metodo: 'POST', ruta: '/api/solicitudes/:id/rechazar', minimo: 'staff' },
  { metodo: 'GET', ruta: '/api/mis-prestamos', minimo: 'usuario' },
  { metodo: 'GET', ruta: '/api/mis-avisos', minimo: 'usuario' },
];

const ROLES: Rol[] = ['usuario', 'encargado', 'administrador'];
const puedeEntrar = (rol: Rol, minimo: Minimo): boolean =>
  minimo === 'publica' ||
  minimo === 'sesion' ||
  (minimo === 'usuario' && rol === 'usuario') ||
  (minimo === 'staff' && rol !== 'usuario') ||
  (minimo === 'administrador' && rol === 'administrador');
const etiquetaDe = (r: RutaDeLaApi) => `${r.metodo} ${r.ruta}`;

// --- Las rutas que de verdad tiene la aplicación, leídas de Express ---------------------------

interface CapaExpress {
  route?: { path: string; methods: Record<string, boolean> };
  handle?: { stack?: CapaExpress[] };
  matchers?: Array<(ruta: string) => unknown>;
  // `app.use(función)` sin ruta: Express lo marca así y vale para todo.
  slash?: boolean;
}

// Dónde se montan los routers en app.ts. Un router nuevo que no esté aquí hace fallar la prueba.
const MONTAJES = [
  '/api/auth',
  '/api/usuarios',
  '/api/equipos',
  '/api/prestamos',
  '/api/personas',
  '/api/auditoria',
  '/api/avisos',
  '/api/revision',
  '/api/configuracion',
  '/api/solicitudes',
  '/api/mis-prestamos',
  '/api/mis-avisos',
];

function rutasDeExpress(app: unknown, montajes: string[] = MONTAJES): string[] {
  const pila = (app as { router: { stack: CapaExpress[] } }).router.stack;
  const encontradas: string[] = [];
  for (const capa of pila) {
    if (capa.route) {
      for (const metodo of Object.keys(capa.route.methods)) {
        encontradas.push(`${metodo.toUpperCase()} ${capa.route.path}`);
      }
      continue;
    }
    const interna = capa.handle?.stack;
    if (!interna) {
      // Un middleware de la app. Los generales (json, cookies, el 404 final de /api) valen para
      // cualquier ruta de /api; uno atado a OTRA ruta (app.use('/api/exportar', …)) sería una
      // puerta sin candado que esta prueba no ve: se rechaza.
      const generalDeApi =
        capa.slash === true || (capa.matchers?.some((m) => m('/api/cualquier-cosa')) ?? true);
      assert.ok(generalDeApi, 'hay un manejador montado en la app, fuera de los routers');
      continue;
    }
    const prefijo = montajes.find((p) => capa.matchers?.some((m) => m(p)));
    assert.ok(prefijo, 'hay un router montado en una ruta que la prueba no conoce');
    for (const hija of interna) {
      if (!hija.route) {
        // Un router dentro de otro (router.use('/x', otro)) tiene rutas que aquí no se leen.
        assert.ok(!hija.handle?.stack, `hay un router anidado en ${prefijo}`);
        continue;
      }
      for (const metodo of Object.keys(hija.route.methods)) {
        const sufijo = hija.route.path === '/' ? '' : hija.route.path;
        encontradas.push(`${metodo.toUpperCase()} ${prefijo}${sufijo}`);
      }
    }
  }
  return encontradas;
}

describe('permisos de la API: cada ruta contra cada rol, con la base real', () => {
  let pool: pg.Pool;
  let servidor: Server;
  let url: string;
  let app: ReturnType<typeof crearApp>;
  const cookies = {} as Record<Rol, string>;
  const cookiesTemporal = {} as Record<Rol, string>;

  async function entrar(email: string, password: string): Promise<string> {
    const r = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.getSetCookie()[0] ?? '').split(';')[0];
  }

  async function llamar(r: RutaDeLaApi, cookie?: string): Promise<number> {
    const respuesta = await fetch(`${url}${r.ruta.replaceAll(':id', ID_QUE_NO_EXISTE)}`, {
      method: r.metodo,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: r.metodo === 'GET' ? undefined : '{}',
    });
    return respuesta.status;
  }

  before(async () => {
    pool = crearPool();
    app = crearApp({ pool, limiteLogin: LIMITE_ALTO });
    await new Promise<void>((resolve) => {
      servidor = app.listen(0, () => {
        url = `http://localhost:${(servidor.address() as AddressInfo).port}`;
        resolve();
      });
    });
    for (const rol of ROLES) {
      const normal = await crearUsuarioDePrueba(pool, ETIQUETA, { rol });
      cookies[rol] = await entrar(normal.email, normal.password);
      const temporal = await crearUsuarioDePrueba(pool, ETIQUETA, {
        rol,
        debeCambiarPassword: true,
      });
      cookiesTemporal[rol] = await entrar(temporal.email, temporal.password);
    }
  });

  after(async () => {
    servidor.close();
    await borrarUsuariosDePrueba(pool, ETIQUETA);
    await pool.end();
  });

  test('la tabla cubre todas las rutas de /api, ni una más ni una menos', () => {
    const enLaApp = rutasDeExpress(app).sort();
    const enLaTabla = RUTAS.map(etiquetaDe).sort();
    assert.deepEqual(
      enLaApp,
      enLaTabla,
      'las rutas de la aplicación y las de la tabla de permisos deben ser las mismas',
    );
  });

  test('sin sesión: 401 en toda ruta que no es pública', async () => {
    for (const r of RUTAS.filter((x) => x.minimo !== 'publica')) {
      assert.equal(await llamar(r), 401, etiquetaDe(r));
    }
  });

  test('las rutas públicas contestan sin sesión', async () => {
    assert.equal(await llamar(RUTAS.find((r) => r.ruta === '/api/salud')!), 200);
    assert.equal(await llamar(RUTAS.find((r) => r.ruta === '/api/auth/logout')!), 204);
  });

  for (const rol of ROLES) {
    test(`${rol}: 403 donde su rol no alcanza y nunca 401 ni 5xx donde sí`, async () => {
      for (const r of RUTAS.filter((x) => x.minimo !== 'publica')) {
        if (puedeEntrar(rol, r.minimo)) {
          if (r.noEjecutar) continue;
          const estado = await llamar(r, cookies[rol]);
          assert.ok(
            estado !== 401 && estado !== 403 && estado < 500,
            `${rol} en ${etiquetaDe(r)} recibió ${estado}`,
          );
        } else {
          assert.equal(await llamar(r, cookies[rol]), 403, `${rol} en ${etiquetaDe(r)}`);
        }
      }
    });
  }

  for (const rol of ROLES) {
    test(`${rol} con la contraseña temporal pendiente: 403 en todo salvo /auth/yo y /auth/cambiar-password`, async () => {
      for (const r of RUTAS.filter((x) => x.minimo !== 'publica')) {
        const estado = await llamar(r, cookiesTemporal[rol]);
        if (r.conPasswordTemporal) {
          assert.ok(estado !== 401 && estado !== 403, `${rol} en ${etiquetaDe(r)}: ${estado}`);
        } else {
          assert.equal(estado, 403, `${rol} con contraseña temporal en ${etiquetaDe(r)}`);
        }
      }
    });
  }

  test('una cuenta desactivada no inicia sesión, y desactivarla corta la sesión abierta', async () => {
    const cuenta = await crearUsuarioDePrueba(pool, ETIQUETA, { rol: 'administrador' });
    const cookie = await entrar(cuenta.email, cuenta.password);
    const yo = RUTAS.find((r) => r.ruta === '/api/auth/yo')!;
    assert.equal(await llamar(yo, cookie), 200);

    await pool.query(`update usuario set activo = false where id = $1`, [cuenta.id]);

    assert.equal(await llamar(yo, cookie), 401);
    const r = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: cuenta.email, password: cuenta.password }),
    });
    assert.equal(r.status, 401);
  });
});

// El recorrido de arriba tiene que gritar ante lo que no sabe leer, no saltárselo: si no, una ruta
// añadida «por un lado raro» saldría sin candado y la prueba de cobertura seguiría en verde.
describe('rutasDeExpress: lo que no reconoce hace fallar la prueba', () => {
  test('lee las rutas de un router montado', () => {
    const app = express();
    const router = express.Router();
    router.get('/', (_req, res) => res.end());
    router.post('/:id/baja', (_req, res) => res.end());
    app.use('/api/equipos', router);
    assert.deepEqual(rutasDeExpress(app, ['/api/equipos']).sort(), [
      'GET /api/equipos',
      'POST /api/equipos/:id/baja',
    ]);
  });

  test('un router anidado dentro de otro no pasa en silencio', () => {
    const app = express();
    const router = express.Router();
    const anidado = express.Router();
    anidado.get('/csv', (_req, res) => res.end());
    router.use('/exportar', anidado);
    app.use('/api/equipos', router);
    assert.throws(() => rutasDeExpress(app, ['/api/equipos']), /anidado/);
  });

  test('un manejador montado directo en la app, fuera de los routers, no pasa en silencio', () => {
    const app = express();
    app.use('/api/exportar', (_req, res) => res.end());
    assert.throws(() => rutasDeExpress(app, ['/api/equipos']), /fuera de los routers/);
  });

  test('el 404 final de /api y los middleware sin ruta propia sí se aceptan', () => {
    const app = express();
    app.use(express.json());
    app.use('/api', (_req, res) => res.status(404).end());
    assert.deepEqual(rutasDeExpress(app, ['/api/equipos']), []);
  });
});
