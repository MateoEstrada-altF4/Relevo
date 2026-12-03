import { expect, test } from '@playwright/test';
import { anotarMantenimiento, crearEquipo, darDeBaja, iniciarSesion, NOMBRE_DE } from './ayudas.ts';

const VACIO = 'Este equipo todavía no tiene mantenimientos.';

test.describe('historial de mantenimiento', () => {
  test('muestra los servicios del equipo con su fecha, su texto y quién los anotó', async ({
    page,
    request,
  }) => {
    const equipo = await crearEquipo(request);
    await anotarMantenimiento(request, equipo.id, 'Cambio de batería');
    await iniciarSesion(page, 'encargado');

    await page.getByRole('button', { name: `Ver los mantenimientos de ${equipo.nombre}` }).click();

    const ventana = page.getByRole('dialog');
    await expect(
      ventana.getByRole('heading', { name: `Mantenimientos de ${equipo.nombre}` }),
    ).toBeVisible();
    await expect(ventana.getByText('Cambio de batería')).toBeVisible();
    await expect(ventana.getByText(`Lo anotó ${NOMBRE_DE.encargado}`)).toBeVisible();
    await expect(ventana.getByText(VACIO)).toHaveCount(0);
  });

  test('un equipo sin mantenimientos dice que todavía no tiene', async ({ page, request }) => {
    const equipo = await crearEquipo(request);
    await iniciarSesion(page, 'encargado');

    await page.getByRole('button', { name: `Ver los mantenimientos de ${equipo.nombre}` }).click();

    await expect(page.getByRole('dialog').getByText(VACIO)).toBeVisible();
  });

  test('si el servidor falla, muestra el error y se recupera con Reintentar', async ({
    page,
    request,
  }) => {
    const equipo = await crearEquipo(request);
    await anotarMantenimiento(request, equipo.id, 'Revisión del cargador');
    await iniciarSesion(page, 'encargado');

    // El historial falla (como si se cayera la red) hasta que se quite el bloqueo.
    const ruta = '**/api/equipos/*/mantenimientos';
    await page.route(ruta, (peticion) => peticion.abort());
    await page.getByRole('button', { name: `Ver los mantenimientos de ${equipo.nombre}` }).click();
    const ventana = page.getByRole('dialog');
    await expect(ventana.getByRole('alert')).toBeVisible();

    await page.unroute(ruta);
    await ventana.getByRole('button', { name: 'Reintentar' }).click();
    await expect(ventana.getByText('Revisión del cargador')).toBeVisible();
    await expect(ventana.getByRole('alert')).toHaveCount(0);
  });

  test('un equipo de baja conserva su historial a la vista del administrador', async ({
    page,
    request,
  }) => {
    const equipo = await crearEquipo(request);
    await anotarMantenimiento(request, equipo.id, 'Servicio antes de la baja');
    await darDeBaja(request, equipo.id);
    await iniciarSesion(page, 'administrador');

    await page.getByRole('button', { name: `Ver los mantenimientos de ${equipo.nombre}` }).click();

    await expect(page.getByRole('dialog').getByText('Servicio antes de la baja')).toBeVisible();
  });
});
