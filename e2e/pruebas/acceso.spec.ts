import { expect, test } from '@playwright/test';
import { iniciarSesion } from './ayudas.ts';

test.describe('inicio de sesión', () => {
  test('una contraseña incorrecta muestra el error y no deja entrar', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Correo').fill('encargado@relevo.test');
    await page.getByLabel('Contraseña').fill('esta-no-es-la-contraseña');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos');
    await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  });

  test('el encargado entra al Inventario', async ({ page }) => {
    await iniciarSesion(page, 'encargado');
    await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible();
  });

  test('el administrador entra a Equipos', async ({ page }) => {
    await iniciarSesion(page, 'administrador');
    await expect(page.getByRole('heading', { level: 1, name: 'Equipos' })).toBeVisible();
  });
});
