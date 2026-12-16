import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { diaUtc, iniciarSesion, NOMBRE_DE } from './ayudas.ts';

// El recorrido completo de la vida de un préstamo, con las pantallas reales y varias personas:
// el administrador da de alta el equipo; el encargado lo presta, lo consulta, corrige la fecha,
// elimina ese préstamo por error (con motivo), presta otra vez y devuelve; el administrador ve el
// rastro en Auditoría; y quien solo es «usuario» no tiene a dónde entrar.
test('el recorrido completo: crear, consultar, corregir, eliminar con motivo y devolver', async ({
  browser,
  page,
}) => {
  const serie = `e2e-${randomUUID().slice(0, 8)}`;
  const persona = `Persona recorrido ${randomUUID().slice(0, 8)}`;
  const segundaPersona = `Segunda persona ${randomUUID().slice(0, 8)}`;
  const nota = `Nota del recorrido ${randomUUID().slice(0, 8)}`;
  const motivoCorreccion = `Fecha mal anotada ${randomUUID().slice(0, 8)}`;
  const motivoEliminacion = `Se registró por error ${randomUUID().slice(0, 8)}`;
  const nuevaFecha = diaUtc(14);

  // 1. CREAR. El administrador da de alta un equipo desde la pantalla de Equipos.
  await iniciarSesion(page, 'administrador');
  await page.getByRole('button', { name: 'Nuevo equipo' }).click();
  await page.getByLabel('Número de serie').fill(serie);
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  // La lista no muestra el número de serie, pero el buscador sí lo encuentra: así se aísla el equipo.
  await page.getByRole('textbox', { name: 'Buscar equipo' }).fill(serie);
  const filaDelEquipo = page.getByRole('row').filter({ hasText: 'Disponible' });
  await expect(filaDelEquipo).toBeVisible();
  // El número lo asigna el servidor: se lee de la pantalla, como lo vería una persona.
  const nombre = (await filaDelEquipo.locator('strong').first().innerText()).trim();
  expect(nombre).toMatch(/^Laptop \d{2,}$/);

  // 2. CONSULTAR. El encargado presta el equipo y abre el detalle del préstamo.
  const contextoEncargado = await browser.newContext();
  const encargado = await contextoEncargado.newPage();
  await iniciarSesion(encargado, 'encargado');
  await encargado.getByRole('link', { name: 'Préstamos' }).first().click();
  await encargado.getByRole('link', { name: 'Registrar préstamo' }).click();
  await encargado.getByRole('button', { name: nombre, exact: true }).click();
  await encargado.getByLabel('Recibe').fill(persona);
  await encargado.getByRole('button', { name: 'Registrar préstamo' }).click();
  await expect(encargado.getByRole('heading', { name: 'Préstamo registrado' })).toBeVisible();

  await encargado.goto('/prestamos');
  await encargado.getByRole('row', { name: new RegExp(`${nombre}.*${persona}`) }).click();
  await expect(encargado.getByText(persona).first()).toBeVisible();
  await expect(encargado.getByRole('button', { name: 'Registrar devolución' })).toBeVisible();

  // 3. CORREGIR. Cambia la fecha prevista y la nota, con su motivo.
  await encargado.getByRole('button', { name: 'Corregir fecha o nota' }).click();
  const correccion = encargado.getByRole('dialog');
  await correccion.getByLabel('Fecha prevista de devolución').fill(nuevaFecha);
  await correccion.getByLabel('Nota (opcional)').fill(nota);
  await correccion.getByLabel('Motivo (opcional)').fill(motivoCorreccion);
  await correccion.getByRole('button', { name: 'Guardar corrección' }).click();
  await expect(encargado.getByRole('dialog')).toHaveCount(0);
  await expect(encargado.getByText(nota)).toBeVisible();

  // 4. ELIMINAR CON MOTIVO. Ese préstamo se registró por error: se elimina y el equipo queda libre.
  await encargado.getByRole('button', { name: 'Eliminar por error' }).click();
  const eliminacion = encargado.getByRole('dialog');
  await eliminacion.getByLabel('Motivo').fill(motivoEliminacion);
  await eliminacion.getByRole('button', { name: 'Eliminar préstamo' }).click();
  await expect(encargado.getByText(/Préstamo .* eliminado\./)).toBeVisible();
  await expect(encargado.getByRole('row', { name: new RegExp(persona) })).toHaveCount(0);

  // 5. DEVOLVER. El mismo equipo se presta de nuevo (prueba de que quedó libre) y se devuelve.
  await encargado.getByRole('link', { name: 'Registrar préstamo' }).click();
  await encargado.getByRole('button', { name: nombre, exact: true }).click();
  await encargado.getByLabel('Recibe').fill(segundaPersona);
  await encargado.getByRole('button', { name: 'Registrar préstamo' }).click();
  await expect(encargado.getByRole('heading', { name: 'Préstamo registrado' })).toBeVisible();
  await encargado.goto('/prestamos');
  await encargado.getByRole('row', { name: new RegExp(`${nombre}.*${segundaPersona}`) }).click();
  await encargado.getByRole('button', { name: 'Registrar devolución' }).click();
  await encargado.getByRole('dialog').getByRole('button', { name: 'Registrar devolución' }).click();
  await expect(encargado.getByText(/Préstamo .* devuelto\./)).toBeVisible();
  await encargado.getByRole('link', { name: 'Inventario' }).click();
  await expect(encargado.getByRole('listitem', { name: nombre })).toContainText('Disponible');
  await contextoEncargado.close();

  // 6. AUDITORÍA. El administrador ve la corrección y la eliminación, cada una con su motivo.
  await page.getByRole('link', { name: 'Auditoría' }).click();
  const filaCorreccion = page.getByRole('row').filter({ hasText: motivoCorreccion });
  await expect(filaCorreccion).toContainText('Fecha corregida');
  const filaEliminacion = page.getByRole('row').filter({ hasText: motivoEliminacion });
  await expect(filaEliminacion).toContainText('Préstamo eliminado');
  await expect(filaEliminacion).toContainText(persona);

  // 6b. CUENTAS. El administrador también ve quién entra a Relevo, con su rol.
  await page.getByRole('link', { name: 'Cuentas' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'encargado@relevo.test' })).toContainText(
    'Encargado',
  );

  // 7. PERMISOS. Quien solo es «usuario» no tiene Préstamos ni Equipos (solo «Mis préstamos» y «Mis
  // equipos»), ni por la dirección: su dirección lo devuelve a su inicio.
  const contextoUsuario = await browser.newContext();
  const usuario = await contextoUsuario.newPage();
  await iniciarSesion(usuario, 'usuario');
  await expect(usuario.getByRole('link', { name: 'Préstamos', exact: true })).toHaveCount(0);
  await expect(usuario.getByRole('link', { name: 'Equipos', exact: true })).toHaveCount(0);
  await usuario.goto('/prestamos');
  // Primero algo POSITIVO: la sesión cargó y la dirección lo devolvió al inicio. Sin esto, «no hay
  // encabezado» se cumpliría en el primer instante, antes de que la página termine de cargar.
  await expect(usuario.getByText(NOMBRE_DE.usuario).first()).toBeVisible();
  await expect(usuario).toHaveURL(/\/mis-equipos$/);
  await expect(usuario.getByRole('heading', { level: 1, name: 'Préstamos' })).toHaveCount(0);
  await contextoUsuario.close();
});
