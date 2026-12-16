import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { iniciarSesion } from './ayudas.ts';

// El administrador gestiona las cuentas con las pantallas reales: crea una cuenta Usuario, la
// persona entra con la contraseña temporal (y debe cambiarla), el administrador la pasa a
// Encargado y luego la desactiva, y ya no puede entrar. Las reglas de fondo (último administrador,
// personas) las prueban las pruebas del servidor; aquí se comprueba que las pantallas las usan.
test('el administrador crea, edita y desactiva una cuenta', async ({ browser, page }) => {
  const id = randomUUID().slice(0, 8);
  const nombre = `Cuenta e2e ${id}`;
  const email = `e2e-cuenta-${id}@relevo.test`;
  const passwordTemporal = `Temporal-${id}-1`;

  await iniciarSesion(page, 'administrador');
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cuentas' })).toBeVisible();
  // La propia cuenta no se edita: dice «Tú».
  await expect(
    page.getByRole('row').filter({ hasText: 'administrador@relevo.test' }),
  ).toContainText('Tú');

  // CREAR. Un dato mal escrito se avisa en el formulario; después se crea de verdad.
  await page.getByRole('button', { name: 'Nueva cuenta' }).click();
  const nueva = page.getByRole('dialog');
  await nueva.getByLabel('Nombre completo').fill(nombre);
  await nueva.getByLabel('Correo').fill('esto-no-es-un-correo');
  await nueva.getByLabel('Contraseña temporal').fill(passwordTemporal);
  await nueva.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(nueva.getByRole('alert')).toHaveText('El correo no es válido');
  await nueva.getByLabel('Correo').fill(email);
  await nueva.getByText('Usuario', { exact: true }).click();
  await nueva.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const fila = page.getByRole('row').filter({ hasText: email });
  await expect(fila).toContainText(nombre);
  await expect(fila).toContainText('Usuario');
  await expect(fila).toContainText('Activa');

  // Un correo repetido lo rechaza el servidor y el mensaje se ve en la ventana.
  await page.getByRole('button', { name: 'Nueva cuenta' }).click();
  const repetida = page.getByRole('dialog');
  await repetida.getByLabel('Nombre completo').fill(`Otra ${id}`);
  await repetida.getByLabel('Correo').fill(email);
  await repetida.getByLabel('Contraseña temporal').fill(passwordTemporal);
  await repetida.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(repetida.getByRole('alert')).toHaveText('Ya existe una cuenta con ese correo');
  await repetida.getByRole('button', { name: 'Cancelar' }).click();

  // La persona nueva entra con la contraseña temporal y se le pide cambiarla.
  const contexto = await browser.newContext();
  const persona = await contexto.newPage();
  await persona.goto('/');
  await persona.getByLabel('Correo').fill(email);
  await persona.getByLabel('Contraseña').fill(passwordTemporal);
  await persona.getByRole('button', { name: 'Entrar' }).click();
  await expect(persona.getByRole('heading', { name: 'Cambia tu contraseña' })).toBeVisible();

  // EDITAR. Pasa a Encargado: la lista lo muestra.
  await fila.getByRole('button', { name: `Editar a ${nombre}` }).click();
  const edicion = page.getByRole('dialog');
  await edicion.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(edicion.getByRole('alert')).toHaveText('No cambiaste nada');
  await edicion.getByText('Encargado', { exact: true }).click();
  await edicion.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(fila).toContainText('Encargado');

  // DESACTIVAR. Queda «Desactivada» y su sesión abierta deja de valer.
  await fila.getByRole('button', { name: `Editar a ${nombre}` }).click();
  await page.getByRole('dialog').getByLabel('Cuenta activa').uncheck();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(fila).toContainText('Desactivada');
  await persona.reload();
  await expect(persona.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
  await contexto.close();

  // AUDITORÍA. Los cambios quedaron anotados.
  await page.getByRole('link', { name: 'Auditoría' }).click();
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Rol cambiado' })
      .filter({ hasText: 'usuario → encargado' }),
  ).not.toHaveCount(0);
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Cuenta activada o desactivada' })
      .filter({ hasText: 'desactivada' }),
  ).not.toHaveCount(0);
});
