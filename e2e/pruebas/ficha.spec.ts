import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { crearEquipo, devolverPrestamo, diaUtc, iniciarSesion, prestarVencido } from './ayudas.ts';

// La ficha de un equipo: el encargado la abre desde su Inventario y el administrador desde
// Equipos. Cuenta quién lo tiene ahora y quién lo ha tenido.
test('la ficha del equipo cuenta su historial, para el encargado y el administrador', async ({
  request,
  page,
  browser,
}) => {
  const equipo = await crearEquipo(request);
  const primera = `Primera ${randomUUID().slice(0, 8)}`;
  const segunda = `Segunda ${randomUUID().slice(0, 8)}`;
  await devolverPrestamo(request, await prestarVencido(request, equipo.id, primera));
  // El segundo sale hoy (no puede salir antes de la devolución del primero) y vuelve en 7 días.
  const salida = await request.post('/api/prestamos', {
    data: {
      equipoId: equipo.id,
      persona: segunda,
      fechaSalida: diaUtc(0),
      fechaPrevista: diaUtc(7),
    },
  });
  expect(salida.status(), 'registrar el segundo préstamo').toBe(201);

  // El encargado: desde el Inventario, por el enlace «Ficha» de la tarjeta.
  await iniciarSesion(page, 'encargado');
  await page.getByRole('link', { name: `Ver la ficha de ${equipo.nombre}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: equipo.nombre })).toBeVisible();
  const actual = page.getByRole('region', { name: 'Préstamo actual' });
  await expect(actual).toContainText(`${segunda} lo devuelve el`);
  await expect(actual).toContainText('Quedan');
  const historial = page.getByRole('region', { name: 'Quién lo ha tenido' });
  await expect(historial.getByRole('listitem')).toHaveCount(2);
  await expect(historial.getByRole('listitem').first()).toContainText(segunda);
  await expect(historial.getByRole('listitem').last()).toContainText(primera);
  await expect(historial.getByRole('listitem').last()).toContainText('Devuelto');

  // «Ver préstamo» lleva al detalle del préstamo abierto.
  await actual.getByRole('link', { name: 'Ver préstamo' }).click();
  await expect(page.getByText(segunda).first()).toBeVisible();

  // Volver a la lista y una dirección que no existe.
  await page.goto(`/inventario/${equipo.id}`);
  await page.getByRole('link', { name: 'Inventario' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible();
  await page.goto('/inventario/999999999');
  await expect(page.getByRole('heading', { name: 'Equipo no encontrado' })).toBeVisible();

  // El administrador: desde la tabla de Equipos, por el nombre del equipo.
  const contexto = await browser.newContext();
  const admin = await contexto.newPage();
  await iniciarSesion(admin, 'administrador');
  await admin.getByRole('textbox', { name: 'Buscar equipo' }).fill(equipo.nombre);
  await admin.getByRole('link', { name: `Ficha de ${equipo.nombre}` }).click();
  await expect(admin.getByRole('heading', { level: 1, name: equipo.nombre })).toBeVisible();
  await expect(
    admin.getByRole('region', { name: 'Quién lo ha tenido' }).getByRole('listitem'),
  ).toHaveCount(2);
  await contexto.close();
});
