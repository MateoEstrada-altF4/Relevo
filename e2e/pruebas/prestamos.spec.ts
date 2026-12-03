import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { crearEquipo, iniciarSesion } from './ayudas.ts';

test('un préstamo y su devolución, de principio a fin', async ({ page, request }) => {
  const equipo = await crearEquipo(request);
  const persona = `Persona e2e ${randomUUID().slice(0, 8)}`;
  await iniciarSesion(page, 'encargado');

  // Registrar el préstamo: elegir el equipo, escribir quién lo recibe (las fechas ya vienen
  // con valores por defecto) y confirmar.
  await page.getByRole('link', { name: 'Préstamos' }).first().click();
  await page.getByRole('link', { name: 'Registrar préstamo' }).click();
  await page.getByRole('button', { name: equipo.nombre, exact: true }).click();
  await page.getByLabel('Recibe').fill(persona);
  await page.getByRole('button', { name: 'Registrar préstamo' }).click();

  await expect(page.getByRole('heading', { name: 'Préstamo registrado' })).toBeVisible();
  await expect(page.getByText(`${persona} es ahora responsable de ${equipo.nombre}`)).toBeVisible();

  // El equipo prestado ya no se ofrece para otro préstamo.
  await page.getByRole('link', { name: 'Registrar otro' }).click();
  await expect(page.getByRole('button', { name: equipo.nombre, exact: true })).toHaveCount(0);

  // Su detalle muestra al responsable y lo deja devolver.
  await page.goto('/prestamos');
  await page.getByRole('row', { name: new RegExp(`${equipo.nombre}.*${persona}`) }).click();
  await expect(page.getByText(persona).first()).toBeVisible();
  await page.getByRole('button', { name: 'Registrar devolución' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar devolución' }).click();

  await expect(page.getByText(/Préstamo .* devuelto\./)).toBeVisible();

  // Devuelto, el equipo vuelve a estar disponible en el inventario.
  await page.getByRole('link', { name: 'Inventario' }).click();
  await expect(page.getByRole('listitem', { name: equipo.nombre })).toContainText('Disponible');
});
