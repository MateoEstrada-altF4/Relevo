import { expect, test } from '@playwright/test';
import { crearEquipo, iniciarSesion } from './ayudas.ts';

test('enviar un equipo a mantenimiento y registrar el servicio', async ({ page, request }) => {
  const equipo = await crearEquipo(request);
  await iniciarSesion(page, 'encargado');
  const tarjeta = page.getByRole('listitem', { name: equipo.nombre });
  await expect(tarjeta).toContainText('Disponible');

  // Enviarlo: queda en mantenimiento (y por eso ya no se puede prestar).
  await tarjeta.getByRole('button', { name: `Enviar ${equipo.nombre} a mantenimiento` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar a mantenimiento' }).click();
  await expect(tarjeta).toContainText('En mantenimiento');

  // Registrar lo que se le hizo: vuelve a estar disponible.
  await tarjeta
    .getByRole('button', { name: `Registrar mantenimiento de ${equipo.nombre}` })
    .click();
  await page.getByLabel('Qué se le hizo').fill('Limpieza interna y cambio de pasta térmica');
  await page.getByRole('dialog').getByRole('button', { name: 'Registrar mantenimiento' }).click();
  await expect(tarjeta).toContainText('Disponible');
  await expect(tarjeta).not.toContainText('sin mantenimiento programado');
});
