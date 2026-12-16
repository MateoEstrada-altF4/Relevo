import { expect, test } from '@playwright/test';
import { iniciarSesion } from './ayudas.ts';

// El administrador reprograma la revisión diaria y la ejecuta a mano desde su pantalla. La
// programación es una sola fila que comparten el reloj y las demás pruebas (avisos calcula «hoy»
// con su zona), así que la prueba la deja como estaba al terminar.
test('el administrador ve la revisión, la ejecuta y cambia su hora', async ({ page }) => {
  await iniciarSesion(page, 'administrador');
  await page.getByRole('link', { name: 'Revisión diaria' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Revisión diaria' })).toBeVisible();

  const hora = page.getByRole('textbox', { name: /^Hora/ });
  const original = await hora.inputValue();
  const zona = await page.getByRole('textbox', { name: /^Zona horaria/ }).inputValue();
  try {
    expect(original).toMatch(/^\d{2}:\d{2}$/);
    await expect(page.getByText(/^Próxima revisión:/)).toBeVisible();

    // Ejecutar ahora: aparece la corrida de hoy con su registro.
    await page.getByRole('button', { name: 'Ejecutar ahora' }).click();
    await expect(page.getByRole('status')).toContainText('Revisión ejecutada');
    const registro = page.getByRole('region', { name: 'Última ejecución' });
    await expect(registro).toContainText('Ejecución de hoy');
    await expect(registro).toContainText('Revisión terminada');

    // Una hora mal escrita se avisa sin guardar nada.
    await hora.fill('25:99');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('alert')).toHaveText('La hora debe ser HH:MM, de 00:00 a 23:59');

    // Una hora válida se guarda y queda en la auditoría.
    const nueva = original === '06:00' ? '06:07' : '06:00';
    await hora.fill(nueva);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Programación guardada' }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByRole('textbox', { name: /^Hora/ })).toHaveValue(nueva);
    await page.getByRole('link', { name: 'Auditoría' }).click();
    await expect(
      page.getByRole('row').filter({ hasText: 'Revisión diaria reprogramada' }).first(),
    ).toBeVisible();
  } finally {
    // Se deja como estaba, también si la prueba falla a medias: la comparten el reloj y las demás.
    const r = await page.request.put('/api/configuracion/revision', {
      data: { hora: original, zonaHoraria: zona },
    });
    expect(r.status(), 'restaurar la programación').toBe(200);
  }
});

test('el encargado no ve la revisión diaria ni entra por la dirección', async ({ page }) => {
  await iniciarSesion(page, 'encargado');
  await expect(page.getByRole('link', { name: 'Revisión diaria' })).toHaveCount(0);
  await page.goto('/revision');
  await expect(page).toHaveURL(/\/inventario$/);
});
