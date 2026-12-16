import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import pg from 'pg';
import type { APIRequestContext, Page } from '@playwright/test';

export type Rol = 'administrador' | 'encargado' | 'usuario';

// Los nombres y correos que crea la semilla del servidor (servidor/src/semilla.ts).
export const NOMBRE_DE: Record<Rol, string> = {
  administrador: 'Administrador de prueba',
  encargado: 'Encargado de prueba',
  usuario: 'Usuario de prueba',
};

function passwordDe(rol: Rol): string {
  const password = process.env[`SEMILLA_PASSWORD_${rol.toUpperCase()}`];
  if (!password) throw new Error(`Falta SEMILLA_PASSWORD_${rol.toUpperCase()}`);
  return password;
}

const correoDe = (rol: Rol) => `${rol}@relevo.test`;

// Inicia sesión por la pantalla, como lo haría una persona, y espera a ver la barra de sesión.
export async function iniciarSesion(page: Page, rol: Rol) {
  await page.goto('/');
  await page.getByLabel('Correo').fill(correoDe(rol));
  await page.getByLabel('Contraseña').fill(passwordDe(rol));
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText(NOMBRE_DE[rol]).first()).toBeVisible();
}

// Inicia sesión por la API: sirve para preparar datos sin pasar por las pantallas. La sesión
// queda en la cookie de este contexto.
async function sesionPorApi(request: APIRequestContext, rol: Rol) {
  const r = await request.post('/api/auth/login', {
    data: { email: correoDe(rol), password: passwordDe(rol) },
  });
  expect(r.status(), 'iniciar sesión por la API').toBe(200);
}

export interface EquipoCreado {
  id: number;
  numero: number;
  // Como lo muestran las pantallas: "Laptop 07".
  nombre: string;
}

// La fecha de hoy (en UTC, como la valida el servidor) más o menos unos días: «AAAA-MM-DD».
export function diaUtc(desdeHoy: number): string {
  return new Date(Date.now() + desdeHoy * 864e5).toISOString().slice(0, 10);
}

// Crea un equipo nuevo por la API (como administrador). Cada prueba crea el suyo: así no depende
// de lo que dejó otra, y su número (que asigna el servidor) lo distingue en las pantallas.
export async function crearEquipo(
  request: APIRequestContext,
  datos: { proximoMantenimiento?: string } = {},
): Promise<EquipoCreado> {
  await sesionPorApi(request, 'administrador');
  const r = await request.post('/api/equipos', {
    data: { tipo: 'laptop', numeroSerie: `e2e-${randomUUID().slice(0, 8)}`, ...datos },
  });
  expect(r.status(), 'crear el equipo').toBe(201);
  const { equipo } = (await r.json()) as { equipo: { id: number; numero: number } };
  return {
    id: equipo.id,
    numero: equipo.numero,
    nombre: `Laptop ${String(equipo.numero).padStart(2, '0')}`,
  };
}

// Anota un mantenimiento ya hecho por la API (como encargado).
export async function anotarMantenimiento(
  request: APIRequestContext,
  equipoId: number,
  descripcion: string,
) {
  await sesionPorApi(request, 'encargado');
  const hoy = new Date().toISOString().slice(0, 10);
  const r = await request.post(`/api/equipos/${equipoId}/mantenimiento`, {
    data: { fecha: hoy, descripcion },
  });
  expect(r.status(), 'anotar el mantenimiento').toBe(201);
}

// Da de baja un equipo por la API (como administrador).
export async function darDeBaja(request: APIRequestContext, equipoId: number) {
  await sesionPorApi(request, 'administrador');
  const r = await request.post(`/api/equipos/${equipoId}/baja`, { data: { motivo: 'Prueba e2e' } });
  expect(r.status(), 'dar de baja el equipo').toBe(200);
}

// Presta un equipo por la API (como encargado) con una devolución que ya se pasó: salió hace 6 días
// y debía volver hace 3. Con las fechas en UTC, de tarde en Guatemala (00:00–06:00 UTC) «hoy» de la
// revisión va un día detrás del UTC: con 3 días el retraso es de 2 a 3 días a cualquier hora (con 2
// habría sido de 1 día, que se escribe «1 día tarde»).
// Devuelve el id del préstamo.
export async function prestarVencido(
  request: APIRequestContext,
  equipoId: number,
  persona: string,
): Promise<number> {
  await sesionPorApi(request, 'encargado');
  const r = await request.post('/api/prestamos', {
    data: { equipoId, persona, fechaSalida: diaUtc(-6), fechaPrevista: diaUtc(-3) },
  });
  expect(r.status(), 'registrar el préstamo vencido').toBe(201);
  const { prestamo } = (await r.json()) as { prestamo: { id: number } };
  return prestamo.id;
}

// Registra la devolución de un préstamo por la API (como encargado), con la fecha de hoy.
export async function devolverPrestamo(request: APIRequestContext, prestamoId: number) {
  await sesionPorApi(request, 'encargado');
  const r = await request.post(`/api/prestamos/${prestamoId}/devolucion`, {
    data: { fechaDevolucion: diaUtc(0) },
  });
  expect(r.status(), 'registrar la devolución').toBe(200);
}

// Presta un equipo por la API (como encargado) a una persona, con las fechas dadas en días desde
// hoy (UTC). El servidor acepta salidas de hasta 7 días atrás. Devuelve el id del préstamo.
export async function prestarA(
  request: APIRequestContext,
  equipoId: number,
  persona: string,
  { salida, prevista }: { salida: number; prevista: number },
): Promise<number> {
  await sesionPorApi(request, 'encargado');
  const r = await request.post('/api/prestamos', {
    data: { equipoId, persona, fechaSalida: diaUtc(salida), fechaPrevista: diaUtc(prevista) },
  });
  expect(r.status(), 'registrar el préstamo').toBe(201);
  const { prestamo } = (await r.json()) as { prestamo: { id: number } };
  return prestamo.id;
}

// Hace que la cuenta de prueba del rol usuario tenga su persona (persona.usuario_id): sin ella, no
// ve ningún préstamo. Ninguna ruta crea esa fila todavía, así que se hace por SQL con las mismas
// variables PG* del servidor. Se puede repetir: si ya hay una persona con ese nombre (porque un
// préstamo la creó por su nombre) solo se le liga la cuenta. Devuelve el nombre de la persona.
export async function vincularPersonaDelUsuario(): Promise<string> {
  const nombre = NOMBRE_DE.usuario;
  const cliente = new pg.Client();
  await cliente.connect();
  try {
    await cliente.query(
      `insert into persona (nombre, usuario_id)
       select $1, id from usuario where lower(email) = $2
       on conflict (lower(nombre)) do update set usuario_id = excluded.usuario_id`,
      [nombre, correoDe('usuario')],
    );
  } finally {
    await cliente.end();
  }
  return nombre;
}

// Ejecuta la revisión diaria por la API (como administrador): crea los avisos de los préstamos que
// ya vencieron. La revisión automática está apagada en las pruebas, así que se pide a mano.
export async function ejecutarRevision(request: APIRequestContext) {
  await sesionPorApi(request, 'administrador');
  const r = await request.post('/api/avisos/revision');
  expect(r.status(), 'ejecutar la revisión').toBe(200);
}

// Pide un equipo por la API (como usuario), con las fechas dadas en días desde hoy (UTC). La
// persona sale de la cuenta, así que antes hay que haberla vinculado (vincularPersonaDelUsuario).
// Devuelve el id de la solicitud.
export async function solicitarEquipoPorApi(
  request: APIRequestContext,
  equipoId: number,
  { desde, hasta }: { desde: number; hasta: number },
): Promise<number> {
  await sesionPorApi(request, 'usuario');
  const r = await request.post('/api/solicitudes', {
    data: {
      tipo: 'equipo',
      equipoId,
      fechaDesde: diaUtc(desde),
      fechaHasta: diaUtc(hasta),
      motivo: 'Prueba e2e',
    },
  });
  expect(r.status(), 'pedir el equipo').toBe(201);
  const { solicitud } = (await r.json()) as { solicitud: { id: number } };
  return solicitud.id;
}

// Rechaza por la API (como encargado) todas las solicitudes que esperan respuesta, para que las de
// una prueba no queden escondidas tras las que dejó otra en la bandeja (se muestran las más
// antiguas primero y por páginas).
export async function despejarSolicitudes(request: APIRequestContext) {
  await sesionPorApi(request, 'encargado');
  for (;;) {
    const lista = await request.get('/api/solicitudes?estado=en_revision');
    expect(lista.status(), 'leer las solicitudes').toBe(200);
    const { solicitudes } = (await lista.json()) as { solicitudes: { id: number }[] };
    if (solicitudes.length === 0) return;
    for (const { id } of solicitudes) {
      const r = await request.post(`/api/solicitudes/${id}/rechazar`, {
        data: { respuesta: 'Limpieza de las pruebas e2e' },
      });
      expect(r.status(), 'rechazar la solicitud').toBe(200);
    }
  }
}
