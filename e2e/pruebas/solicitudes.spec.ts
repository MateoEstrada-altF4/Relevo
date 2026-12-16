import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import {
  crearEquipo,
  despejarSolicitudes,
  diaUtc,
  iniciarSesion,
  NOMBRE_DE,
  prestarA,
  solicitarEquipoPorApi,
  vincularPersonaDelUsuario,
} from './ayudas.ts';
import type { Rol } from './ayudas.ts';

// El recorrido de las solicitudes (bocetos 38, 39, 40, 43 y 45): el usuario pide un equipo o más
// tiempo y el encargado responde. Cada persona trabaja en su propio contexto de navegador, con su
// propia sesión, como en la vida real.

const barra = (page: Page) => page.getByRole('navigation', { name: 'Principal' });

// Abre una sesión de otro rol en un contexto aparte (la cookie de uno no pisa la del otro).
async function abrirComo(browser: Browser, baseURL: string | undefined, rol: Rol) {
  const contexto = await browser.newContext({ baseURL, locale: 'es-GT' });
  const page = await contexto.newPage();
  await iniciarSesion(page, rol);
  return { page, cerrar: () => contexto.close() };
}

// La tarjeta de una solicitud en la bandeja del encargado, por la persona y el equipo.
const tarjetaDe = (page: Page, equipo: string) =>
  page.getByRole('listitem', { name: `${NOMBRE_DE.usuario}, ${equipo}`, exact: true });

test.beforeEach(async ({ request }) => {
  await vincularPersonaDelUsuario();
  await despejarSolicitudes(request);
});

test('el usuario pide un equipo, el encargado lo aprueba y aparece como préstamo', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const equipo = await crearEquipo(request);
  await iniciarSesion(page, 'usuario');

  // Disponibles (37) → Solicitar equipo (38): el equipo llega elegido desde la tarjeta.
  await barra(page).getByRole('link', { name: 'Disponibles' }).click();
  await page.getByRole('link', { name: `Solicitar ${equipo.nombre}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Solicitar equipo' })).toBeVisible();
  await expect(page.getByRole('button', { name: equipo.nombre, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Un «hasta» que no es posterior a «desde» no se envía: el propio campo de fecha lo impide
  // (su mínimo es el día siguiente) y no sale ninguna petición.
  await page.getByLabel('Lo necesito desde').fill(diaUtc(1));
  await page.getByLabel('Hasta').fill(diaUtc(1));
  await page.getByLabel('Para qué lo necesitas').fill('Presentación con clientes');
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('input:invalid')).toHaveCount(1);
  await expect(page).toHaveURL(/\/disponibles\/solicitar/);
  await page.getByLabel('Hasta').fill(diaUtc(4));
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();

  // Solicitud enviada (39): dice que todavía no está reservado.
  await expect(page).toHaveURL(/\/mis-solicitudes\/enviada$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Solicitud enviada' })).toBeVisible();
  await expect(page.getByText(`Pediste ${equipo.nombre} del`)).toContainText(
    'Todavía no está reservado',
  );
  // La confirmación se ve una sola vez: al recargar se vuelve a la lista.
  await page.reload();
  await expect(page).toHaveURL(/\/mis-solicitudes$/);

  // Mis solicitudes (40): en revisión.
  const suya = page.getByRole('listitem', { name: `${equipo.nombre}, solicitud de equipo` });
  await expect(suya).toContainText('En revisión');
  await expect(suya).toContainText('El encargado la está revisando.');

  // Atender solicitudes (45): el encargado ve el contador, la tarjeta y aprueba.
  const encargado = await abrirComo(browser, baseURL, 'encargado');
  const bandeja = encargado.page;
  await expect(
    barra(bandeja).getByRole('link', { name: /^Solicitudes, \d+ en revisión$/ }),
  ).toBeVisible();
  await barra(bandeja)
    .getByRole('link', { name: /^Solicitudes/ })
    .click();
  const tarjeta = tarjetaDe(bandeja, equipo.nombre);
  await expect(tarjeta).toContainText('Presentación con clientes');
  await tarjeta.getByRole('button', { name: /^Aprobar/ }).click();
  await expect(bandeja.getByRole('status')).toContainText(
    `Aprobaste ${equipo.nombre} para ${NOMBRE_DE.usuario}: ya es un préstamo.`,
  );
  await expect(tarjeta).toHaveCount(0);

  // «Ver préstamo» lleva al préstamo creado, a nombre de quien lo pidió.
  await bandeja.getByRole('link', { name: 'Ver préstamo' }).click();
  await expect(bandeja.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(bandeja.getByText(NOMBRE_DE.usuario).first()).toBeVisible();
  await expect(bandeja.getByText(equipo.nombre).first()).toBeVisible();

  // El equipo ya no se ofrece, y en la lista de préstamos del encargado aparece.
  await barra(bandeja).getByRole('link', { name: 'Préstamos' }).click();
  await expect(bandeja.getByRole('row', { name: new RegExp(`${equipo.nombre} `) })).toContainText(
    NOMBRE_DE.usuario,
  );
  await encargado.cerrar();

  // El usuario lo ve aprobado y como préstamo suyo.
  // No hay tiempo real: la lista se actualiza al volver a abrir la pantalla.
  await page.reload();
  await expect(suya).toContainText('Aprobada por Encargado de prueba');
  await barra(page).getByRole('link', { name: 'Mis préstamos' }).click();
  await expect(page.getByRole('row', { name: new RegExp(`^${equipo.nombre} `) })).toBeVisible();
  await barra(page).getByRole('link', { name: 'Disponibles' }).click();
  await expect(page.getByRole('listitem', { name: equipo.nombre, exact: true })).toHaveCount(0);
});

test('rechazar exige una razón, y el usuario la lee en «Mis solicitudes»', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const equipo = await crearEquipo(request);
  await solicitarEquipoPorApi(request, equipo.id, { desde: 1, hasta: 3 });

  const encargado = await abrirComo(browser, baseURL, 'encargado');
  const bandeja = encargado.page;
  await barra(bandeja)
    .getByRole('link', { name: /^Solicitudes/ })
    .click();
  await tarjetaDe(bandeja, equipo.nombre)
    .getByRole('button', { name: /^Rechazar/ })
    .click();

  // Sin razón no se rechaza: el formulario no sale y la solicitud sigue en revisión.
  const dialogo = bandeja.getByRole('dialog', { name: 'Rechazar solicitud' });
  await dialogo.getByRole('button', { name: 'Rechazar solicitud' }).click();
  await expect(dialogo).toBeVisible();
  // Una razón en blanco (solo espacios) tampoco vale: la rechaza el cliente antes de enviarla.
  await dialogo.getByLabel('Razón del rechazo').fill('   ');
  await dialogo.getByRole('button', { name: 'Rechazar solicitud' }).click();
  await expect(dialogo.getByRole('alert')).toHaveText('Escribe la razón del rechazo');

  await dialogo.getByLabel('Razón del rechazo').fill('Ya estaba prestada en esas fechas');
  await dialogo.getByRole('button', { name: 'Rechazar solicitud' }).click();
  await expect(bandeja.getByRole('status')).toContainText(
    `Rechazaste la solicitud de ${NOMBRE_DE.usuario} (${equipo.nombre}).`,
  );
  await expect(tarjetaDe(bandeja, equipo.nombre)).toHaveCount(0);

  // Aparece en «Rechazadas», con la respuesta.
  await bandeja.getByRole('button', { name: /^Rechazadas/ }).click();
  await expect(tarjetaDe(bandeja, equipo.nombre)).toContainText(
    'Respuesta: Ya estaba prestada en esas fechas',
  );
  await encargado.cerrar();

  await iniciarSesion(page, 'usuario');
  await barra(page).getByRole('link', { name: 'Mis solicitudes' }).click();
  await page.getByRole('button', { name: /^Rechazadas/ }).click();
  await expect(page).toHaveURL(/estado=rechazadas/);
  const suya = page.getByRole('listitem', { name: `${equipo.nombre}, solicitud de equipo` });
  await expect(suya).toContainText('Rechazada');
  await expect(suya).toContainText('Ya estaba prestada en esas fechas');
});

test('si el equipo ya no está disponible, aprobar avisa con el motivo y se puede rechazar con una explicación', async ({
  request,
  browser,
  baseURL,
}) => {
  const equipo = await crearEquipo(request);
  await solicitarEquipoPorApi(request, equipo.id, { desde: 1, hasta: 3 });
  // Mientras la solicitud espera, el encargado presta ese equipo a otra persona a mano: una
  // solicitud en revisión no aparta nada.
  await prestarA(request, equipo.id, 'Alguien más (e2e)', { salida: 0, prevista: 5 });

  const encargado = await abrirComo(browser, baseURL, 'encargado');
  const bandeja = encargado.page;
  await barra(bandeja)
    .getByRole('link', { name: /^Solicitudes/ })
    .click();
  const tarjeta = tarjetaDe(bandeja, equipo.nombre);
  await tarjeta.getByRole('button', { name: /^Aprobar/ }).click();

  // El 409 se ve en la tarjeta, con el motivo, y la solicitud sigue en revisión.
  await expect(tarjeta.getByRole('alert')).toHaveText(
    'El equipo ya no está disponible: no se puede aprobar',
  );
  await expect(tarjeta).toContainText('puedes rechazarla explicando el motivo');
  await expect(tarjeta.getByRole('button', { name: /^Rechazar/ })).toBeEnabled();
  // No se creó ningún préstamo a nombre del usuario por esta solicitud.
  await expect(bandeja.getByRole('status')).toHaveCount(0);

  await tarjeta.getByRole('button', { name: /^Rechazar/ }).click();
  const dialogo = bandeja.getByRole('dialog', { name: 'Rechazar solicitud' });
  await dialogo.getByLabel('Razón del rechazo').fill('Se le prestó a otra persona');
  await dialogo.getByRole('button', { name: 'Rechazar solicitud' }).click();
  await expect(bandeja.getByRole('status')).toContainText('Rechazaste la solicitud');
  await expect(tarjeta).toHaveCount(0);
  await encargado.cerrar();
});

test('si otra persona ya respondió, la bandeja lo dice y se actualiza', async ({
  request,
  browser,
  baseURL,
}) => {
  const equipo = await crearEquipo(request);
  const idSolicitud = await solicitarEquipoPorApi(request, equipo.id, { desde: 1, hasta: 3 });

  const encargado = await abrirComo(browser, baseURL, 'encargado');
  const bandeja = encargado.page;
  await barra(bandeja)
    .getByRole('link', { name: /^Solicitudes/ })
    .click();
  await expect(tarjetaDe(bandeja, equipo.nombre)).toBeVisible();

  // Otra persona del personal la rechaza mientras esta pantalla sigue abierta con la lista vieja.
  const rechazo = await bandeja.request.post(`/api/solicitudes/${idSolicitud}/rechazar`, {
    data: { respuesta: 'Respondida por otra persona' },
  });
  expect(rechazo.status()).toBe(200);

  await tarjetaDe(bandeja, equipo.nombre)
    .getByRole('button', { name: /^Aprobar/ })
    .click();
  await expect(bandeja.getByRole('alert')).toContainText('La solicitud ya fue respondida');
  await expect(tarjetaDe(bandeja, equipo.nombre)).toHaveCount(0);
  await encargado.cerrar();
});

test('el usuario pide más tiempo sobre un préstamo propio y el encargado lo aprueba', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const persona = await vincularPersonaDelUsuario();
  const equipo = await crearEquipo(request);
  await prestarA(request, equipo.id, persona, { salida: -2, prevista: 5 });
  await iniciarSesion(page, 'usuario');

  await barra(page).getByRole('link', { name: 'Mis préstamos' }).click();
  await page.getByRole('link', { name: equipo.nombre, exact: true }).click();
  await page.getByRole('link', { name: 'Pedir más tiempo' }).click();

  // Pedir más tiempo (43): la ventana se abre sobre el préstamo.
  const ventana = page.getByRole('dialog', { name: `Pedir más tiempo para ${equipo.nombre}` });
  await expect(ventana).toBeVisible();
  // Una fecha que no es posterior al vencimiento no se envía: el campo de fecha la marca inválida
  // y la ventana sigue abierta.
  await ventana.getByLabel('Nueva fecha de devolución').fill(diaUtc(5));
  await ventana.getByLabel('Motivo').fill('La presentación se movió');
  await ventana.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(ventana.locator('input:invalid')).toHaveCount(1);
  await expect(ventana).toBeVisible();
  await ventana.getByLabel('Nueva fecha de devolución').fill(diaUtc(12));
  await ventana.getByRole('button', { name: 'Enviar solicitud' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Solicitud enviada' })).toBeVisible();
  await expect(page.getByText(`Pediste más tiempo para ${equipo.nombre}`)).toContainText(
    'tu fecha sigue siendo el',
  );

  // Con una petición esperando, el préstamo ya no ofrece pedir otra.
  await barra(page).getByRole('link', { name: 'Mis préstamos' }).click();
  await page.getByRole('link', { name: equipo.nombre, exact: true }).click();
  await expect(page.getByText('Ya pediste más tiempo: espera la respuesta.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pedir más tiempo' })).toHaveCount(0);
  // Y la dirección de la ventana no abre nada: vuelve al préstamo.
  await page.goto(`${new URL(page.url()).pathname}/mas-tiempo`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/mis-prestamos\/\d+$/);

  // El encargado lo ve como «Más tiempo», con la fecha de antes y la nueva, y lo aprueba.
  const encargado = await abrirComo(browser, baseURL, 'encargado');
  const bandeja = encargado.page;
  await barra(bandeja)
    .getByRole('link', { name: /^Solicitudes/ })
    .click();
  const tarjeta = tarjetaDe(bandeja, equipo.nombre);
  await expect(tarjeta).toContainText('Más tiempo');
  await expect(tarjeta).toContainText('Pide devolverlo el');
  await tarjeta.getByRole('button', { name: /^Aprobar/ }).click();
  await expect(bandeja.getByRole('status')).toContainText(
    `Aprobaste más tiempo para ${equipo.nombre}`,
  );
  await encargado.cerrar();

  // El préstamo del usuario ya vence en la fecha nueva, y puede pedir otra vez.
  await page.reload();
  await expect(page.getByText('Ya pediste más tiempo: espera la respuesta.')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Pedir más tiempo' })).toBeVisible();
  await barra(page).getByRole('link', { name: 'Mis solicitudes' }).click();
  await expect(page.getByRole('listitem', { name: `${equipo.nombre}, más tiempo` })).toContainText(
    'Aprobada',
  );
});

test('las solicitudes siguen los permisos de cada rol', async ({ page, browser, baseURL }) => {
  // El usuario no entra a la bandeja ni puede responder: lo decide el servidor.
  await iniciarSesion(page, 'usuario');
  await page.goto('/solicitudes');
  await expect(page).toHaveURL(/\/mis-equipos$/);
  expect((await page.request.post('/api/solicitudes/1/aprobar', { data: {} })).status()).toBe(403);
  expect(
    (await page.request.post('/api/solicitudes/1/rechazar', { data: { respuesta: 'x' } })).status(),
  ).toBe(403);

  // El encargado no pide ni ve «Mis solicitudes».
  const encargado = await abrirComo(browser, baseURL, 'encargado');
  for (const ruta of ['/mis-solicitudes', '/disponibles/solicitar', '/mis-solicitudes/enviada']) {
    await encargado.page.goto(ruta);
    await expect(encargado.page).toHaveURL(/\/inventario$/);
  }
  const pedido = await encargado.page.request.post('/api/solicitudes', {
    data: {
      tipo: 'equipo',
      equipoId: 1,
      fechaDesde: diaUtc(1),
      fechaHasta: diaUtc(2),
      motivo: 'x',
    },
  });
  expect(pedido.status()).toBe(403);
  await encargado.cerrar();
});

test('si falla la lectura de las solicitudes, se avisa y «Reintentar» la vuelve a pedir', async ({
  page,
}) => {
  let fallar = true;
  await page.route('**/api/solicitudes*', (ruta) =>
    fallar
      ? ruta.fulfill({ status: 503, json: { error: 'El servidor no está disponible' } })
      : ruta.continue(),
  );
  await iniciarSesion(page, 'usuario');
  await barra(page).getByRole('link', { name: 'Mis solicitudes' }).click();
  await expect(page.getByRole('alert')).toContainText('El servidor no está disponible');

  fallar = false;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Todas/ })).toBeVisible();
});
