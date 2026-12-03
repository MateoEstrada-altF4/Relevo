import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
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

// Crea un equipo nuevo por la API (como administrador). Cada prueba crea el suyo: así no depende
// de lo que dejó otra, y su número (que asigna el servidor) lo distingue en las pantallas.
export async function crearEquipo(request: APIRequestContext): Promise<EquipoCreado> {
  await sesionPorApi(request, 'administrador');
  const r = await request.post('/api/equipos', {
    data: { tipo: 'laptop', numeroSerie: `e2e-${randomUUID().slice(0, 8)}` },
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
