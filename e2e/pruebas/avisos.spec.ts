import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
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

// Una revisión fallida se ve distinto según el rol. Provocar una falla real exigiría romper la base,
// así que se simula la respuesta de GET /api/avisos (como la mandaría el servidor a cada rol).
const ERROR_TECNICO = 'relation "tabla_secreta" does not exist';

async function simularRevisionFallida(page: Page, error: string | null) {
  await page.route('**/api/avisos', (ruta) =>
    ruta.fulfill({
      json: {
        avisos: [],
        total: 0,
        zonaHoraria: 'America/Guatemala',
        ultimaRevision: {
          iniciadoEn: '2026-12-04T12:00:00.000Z',
          estado: 'fallida',
          avisosCreados: 0,
          error,
        },
      },
    }),
  );
}

test('si la revisión falló, el administrador ve el error y puede reintentar', async ({ page }) => {
  await simularRevisionFallida(page, ERROR_TECNICO);
  await iniciarSesion(page, 'administrador');
  await page.getByRole('link', { name: /^Avisos/ }).click();

  await expect(page.getByRole('alert')).toContainText(ERROR_TECNICO);
  await expect(page.getByRole('button', { name: 'Revisar ahora' })).toBeVisible();
  // La hora se muestra en la zona de la revisión (Guatemala), no en la del navegador.
  await expect(page.getByText('Última revisión: 4 dic 2026, 06:00 · fallida')).toBeVisible();
});

test('si la revisión falló, el encargado lo sabe pero no ve el detalle técnico', async ({
  page,
}) => {
  await simularRevisionFallida(page, null);
  await iniciarSesion(page, 'encargado');
  await page.getByRole('link', { name: /^Avisos/ }).click();

  // Es texto de la página, no una actualización en vivo: un párrafo normal, sin `role`
  // (un `status` puede saltárselo un lector de pantalla si ya estaba al cargar).
  const franja = page.getByText(/puede estar incompleta/);
  await expect(franja).toBeVisible();
  await expect(franja).not.toHaveAttribute('role', /.+/);
  await expect(page.getByText('tabla_secreta')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Revisar ahora' })).toHaveCount(0);
});

test('si «Revisar ahora» falla, la pantalla deja de decir que la última revisión salió bien', async ({
  page,
}) => {
  // Antes de pulsar, la última revisión es correcta; el servidor falla al ejecutarla y, desde ese
  // momento, la última corrida es la fallida (como quedaría en la base).
  let fallo = false;
  await page.route('**/api/avisos', (ruta) =>
    ruta.fulfill({
      json: {
        avisos: [],
        total: 0,
        zonaHoraria: 'America/Guatemala',
        ultimaRevision: {
          iniciadoEn: '2026-12-04T12:00:00.000Z',
          estado: fallo ? 'fallida' : 'correcta',
          avisosCreados: 0,
          error: fallo ? ERROR_TECNICO : null,
        },
      },
    }),
  );
  await page.route('**/api/avisos/revision', (ruta) => {
    fallo = true;
    return ruta.fulfill({ status: 500, json: { error: 'Error interno' } });
  });
  await iniciarSesion(page, 'administrador');
  await page.getByRole('link', { name: /^Avisos/ }).click();
  await expect(page.getByText('Última revisión: 4 dic 2026, 06:00 · correcta')).toBeVisible();

  await page.getByRole('button', { name: 'Revisar ahora' }).click();

  await expect(page.getByText('Última revisión: 4 dic 2026, 06:00 · fallida')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: ERROR_TECNICO })).toBeVisible();
});
