import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { crearEquipo, devolverPrestamo, diaUtc, iniciarSesion, prestarVencido } from './ayudas.ts';

test('la revisión crea los avisos, el contador los cuenta y repetirla no suma', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const vencido = await crearEquipo(request);
  const persona = `Persona e2e ${randomUUID().slice(0, 8)}`;
  const prestamoId = await prestarVencido(request, vencido.id, persona);
  const pendiente = await crearEquipo(request, { proximoMantenimiento: diaUtc(-2) });

  // El administrador ejecuta la revisión y ve los dos avisos.
  await iniciarSesion(page, 'administrador');
  await page.getByRole('link', { name: /^Avisos/ }).click();
  await page.getByRole('button', { name: 'Revisar ahora' }).click();
  await expect(page.getByText(/Revisión hecha: \d+ avisos? nuevos?/)).toBeVisible();

  const filaVencida = page.getByRole('listitem', { name: vencido.nombre });
  await expect(filaVencida).toContainText(persona);
  await expect(filaVencida).toContainText(/d[ií]as? tarde/);
  await expect(page.getByRole('listitem', { name: pendiente.nombre })).toContainText(
    'Mantenimiento',
  );
  // El contador de la barra lateral los cuenta (y el lector de pantalla lo anuncia).
  await expect(page.getByRole('link', { name: /^Avisos, \d+ abiertos?$/ })).toBeVisible();

  // Repetir la revisión no suma nada: cada equipo sigue con un solo aviso.
  await page.getByRole('button', { name: 'Revisar ahora' }).click();
  await expect(page.getByText('Revisión hecha: 0 avisos nuevos')).toBeVisible();
  await expect(page.getByRole('listitem', { name: vencido.nombre })).toHaveCount(1);
  await expect(page.getByRole('listitem', { name: pendiente.nombre })).toHaveCount(1);

  // El encargado ve los mismos avisos, pero no puede ejecutar la revisión.
  const contexto = await browser.newContext({ baseURL, locale: 'es-GT' });
  const paginaEncargado = await contexto.newPage();
  await iniciarSesion(paginaEncargado, 'encargado');
  await paginaEncargado.getByRole('link', { name: /^Avisos/ }).click();
  await expect(paginaEncargado.getByRole('listitem', { name: vencido.nombre })).toBeVisible();
  await expect(paginaEncargado.getByRole('listitem', { name: pendiente.nombre })).toBeVisible();
  await expect(paginaEncargado.getByRole('button', { name: 'Revisar ahora' })).toHaveCount(0);

  // Al devolver el préstamo, su aviso deja de verse; el del mantenimiento sigue.
  await devolverPrestamo(request, prestamoId);
  await paginaEncargado.reload();
  await expect(paginaEncargado.getByRole('listitem', { name: pendiente.nombre })).toBeVisible();
  await expect(paginaEncargado.getByRole('listitem', { name: vencido.nombre })).toHaveCount(0);
  await contexto.close();
});
