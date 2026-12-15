import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  crearEquipo,
  devolverPrestamo,
  ejecutarRevision,
  iniciarSesion,
  prestarA,
  vincularPersonaDelUsuario,
} from './ayudas.ts';

// La barra lateral: sus enlaces se repiten en el contenido («Ver disponibles»).
const barra = (page: Page) => page.getByRole('navigation', { name: 'Principal' });

// El recorrido del rol usuario (pantallas de consulta, bocetos 35 a 44): ve solo lo suyo, en las
// seis pantallas, y no entra a las de otros roles.
test('el usuario ve sus equipos, los disponibles, sus préstamos y sus avisos', async ({
  page,
  request,
}) => {
  const persona = await vincularPersonaDelUsuario();
  const activo = await crearEquipo(request);
  const vencido = await crearEquipo(request);
  const devuelto = await crearEquipo(request);
  const libre = await crearEquipo(request);
  const ajeno = await crearEquipo(request);

  await prestarA(request, activo.id, persona, { salida: -2, prevista: 5 });
  await prestarA(request, vencido.id, persona, { salida: -6, prevista: -3 });
  const idDevuelto = await prestarA(request, devuelto.id, persona, { salida: -5, prevista: -1 });
  await devolverPrestamo(request, idDevuelto);
  // Un préstamo de otra persona: el usuario no debe verlo en ninguna pantalla.
  await prestarA(request, ajeno.id, `Otra persona ${randomUUID().slice(0, 8)}`, {
    salida: -2,
    prevista: 5,
  });
  await ejecutarRevision(request);

  await iniciarSesion(page, 'usuario');

  // Mis equipos (35 y 36): lo que tiene ahora, con la franja de lo vencido.
  await expect(page).toHaveURL(/\/mis-equipos$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Hola, Usuario' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /equipos? vencidos?/ })).toBeVisible();
  const tarjetaActiva = page.getByRole('listitem', { name: activo.nombre, exact: true });
  await expect(tarjetaActiva).toContainText('Quedan 5 días');
  await expect(tarjetaActiva).toContainText('Lo tienes tú');
  await expect(page.getByRole('listitem', { name: vencido.nombre, exact: true })).toContainText(
    /\d+ días? tarde/,
  );
  // Ni lo devuelto, ni lo libre, ni lo ajeno está «en sus manos».
  for (const otro of [devuelto, libre, ajeno]) {
    await expect(page.getByRole('listitem', { name: otro.nombre, exact: true })).toHaveCount(0);
  }
  // Desde que existen las pantallas de solicitudes (#47), «Mis equipos» ofrece pedir más tiempo.
  await expect(
    page.getByRole('link', { name: /Solicitar|Pedir más tiempo/ }).first(),
  ).toBeVisible();

  // Equipos disponibles (37): el libre sí, los prestados no; la búsqueda filtra.
  await barra(page).getByRole('link', { name: 'Disponibles' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Equipos disponibles' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: libre.nombre, exact: true })).toBeVisible();
  for (const prestado of [activo, vencido, ajeno]) {
    await expect(page.getByRole('listitem', { name: prestado.nombre, exact: true })).toHaveCount(0);
  }
  await page.getByLabel('Buscar equipo').fill(libre.nombre);
  await expect(page.getByRole('listitem', { name: libre.nombre, exact: true })).toBeVisible();
  await page.getByLabel('Buscar equipo').fill('no-existe-ese-equipo');
  await expect(page.getByText('Sin resultados para “no-existe-ese-equipo”')).toBeVisible();

  // Mis préstamos (41): los suyos con sus filtros; el filtro vive en la dirección.
  await barra(page).getByRole('link', { name: 'Mis préstamos' }).click();
  const filaDe = (nombre: string) => page.getByRole('row', { name: new RegExp(`^${nombre} `) });
  await expect(filaDe(activo.nombre)).toBeVisible();
  await expect(filaDe(vencido.nombre)).toBeVisible();
  await expect(filaDe(devuelto.nombre)).toContainText('Devuelto');
  await expect(page.getByRole('row', { name: new RegExp(ajeno.nombre) })).toHaveCount(0);

  await page.getByRole('button', { name: /^Devueltos/ }).click();
  await expect(page).toHaveURL(/estado=devueltos/);
  await expect(filaDe(devuelto.nombre)).toBeVisible();
  await expect(filaDe(activo.nombre)).toHaveCount(0);
  await page.getByRole('button', { name: /^Activos/ }).click();
  await expect(filaDe(activo.nombre)).toBeVisible();
  await expect(filaDe(vencido.nombre)).toBeVisible();
  await expect(filaDe(devuelto.nombre)).toHaveCount(0);

  // Mi préstamo (42): el comprobante y cómo devolverlo; «Volver» conserva el filtro.
  await page.getByRole('link', { name: activo.nombre, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: activo.nombre })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Comprobante de préstamo' })).toContainText(
    persona,
  );
  await expect(
    page.getByText('Tú no registras la devolución. Solo el encargado puede hacerlo.'),
  ).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Mis préstamos' }).click();
  await expect(page).toHaveURL(/\/mis-prestamos\?estado=activos$/);

  // Mis avisos (44): el contador de la barra y la lista dicen lo mismo, y llevan al préstamo.
  await expect(barra(page).getByRole('link', { name: /^Avisos, \d+ abiertos?$/ })).toBeVisible();
  await barra(page)
    .getByRole('link', { name: /^Avisos/ })
    .click();
  const aviso = page.getByRole('listitem', { name: vencido.nombre, exact: true });
  await expect(aviso).toContainText(/\d+ días? tarde/);
  await expect(page.getByRole('listitem', { name: activo.nombre, exact: true })).toHaveCount(0);
  await aviso.getByRole('link', { name: /Ver préstamo/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: vencido.nombre })).toBeVisible();
  await expect(page.getByText(/Debías devolverlo el /).first()).toBeVisible();
});

// La interfaz solo oculta: el usuario que escribe la dirección de otro rol vuelve a su inicio, y
// quien decide es el servidor, que le niega esas rutas.
test('un usuario no puede abrir las pantallas de otros roles', async ({ page }) => {
  await iniciarSesion(page, 'usuario');
  for (const ruta of ['/prestamos', '/prestamos/nuevo', '/inventario', '/avisos', '/equipos']) {
    await page.goto(ruta);
    await expect(page).toHaveURL(/\/mis-equipos$/);
  }
  for (const ruta of ['/api/prestamos', '/api/equipos', '/api/avisos', '/api/auditoria']) {
    const respuesta = await page.request.get(ruta);
    expect(respuesta.status(), ruta).toBe(403);
  }
});

test('el encargado y el administrador no entran a las pantallas del usuario', async ({
  page,
  browser,
  baseURL,
}) => {
  await iniciarSesion(page, 'encargado');
  for (const ruta of ['/mis-equipos', '/disponibles', '/mis-prestamos', '/mis-avisos']) {
    await page.goto(ruta);
    await expect(page).toHaveURL(/\/inventario$/);
  }
  for (const ruta of ['/api/mis-prestamos', '/api/mis-avisos']) {
    expect((await page.request.get(ruta)).status(), ruta).toBe(403);
  }

  const contexto = await browser.newContext({ baseURL, locale: 'es-GT' });
  const paginaAdmin = await contexto.newPage();
  await iniciarSesion(paginaAdmin, 'administrador');
  await paginaAdmin.goto('/mis-prestamos');
  await expect(paginaAdmin).toHaveURL(/\/equipos$/);
  await contexto.close();
});

test('si falla la lectura de los préstamos, se avisa y «Reintentar» la vuelve a pedir', async ({
  page,
}) => {
  let fallar = true;
  await page.route('**/api/mis-prestamos*', (ruta) =>
    fallar
      ? ruta.fulfill({ status: 503, json: { error: 'El servidor no está disponible' } })
      : ruta.continue(),
  );
  await iniciarSesion(page, 'usuario');
  await barra(page).getByRole('link', { name: 'Mis préstamos' }).click();
  // «Mis equipos» (el inicio) también pide los préstamos y muestra este mismo aviso: sin esperar
  // el título, se podría ver el aviso de la pantalla anterior y perder su botón a medio clic.
  await expect(page.getByRole('heading', { level: 1, name: 'Mis préstamos' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('El servidor no está disponible');

  fallar = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Todos/ })).toBeVisible();
});
