# Eliminar un préstamo con motivo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el encargado o el administrador eliminen un préstamo abierto registrado por error, con motivo obligatorio y rastro en la auditoría; y cerrar las dos ideas de Jorge del Issue #9.

**Architecture:** `DELETE /api/prestamos/:id` ejecuta una sola sentencia SQL (borra el préstamo abierto, libera el equipo y escribe `eliminar_prestamo` en `auditoria`), como ya hace `eliminarEquipo`. Después, aparte, borra la persona si quedó sin uso. El cliente añade un botón y una ventana en el detalle, sobre el `Modal` existente.

**Tech Stack:** Express 5 + pg + zod (servidor, `node --test` con la base real), React + React Router + Tailwind (cliente).

**Spec:** `docs/superpowers/specs/2026-12-01-eliminar-prestamo-design.md`

## Global Constraints

- Texto de la interfaz y mensajes de error en español; commits en inglés (`feat:`, `fix:`, `docs:`), **sin** `Co-Authored-By` ni "Generated with" (regla de Mateo).
- El esquema no se toca: `auditoria.accion = 'eliminar_prestamo'` ya existe y la base exige `motivo` no vacío para esa acción.
- Motivo: texto recortado, obligatorio, máximo 500 caracteres (`LARGO_MAX_NOTA`).
- Roles: `encargado` y `administrador` (el router de préstamos ya lo impone); `usuario` recibe 403.
- Probar en el puerto **3100** y la base **5434**, nunca en 3000/5433: `PGPORT=5434`.
- Antes de cada commit: `npm run lint`, `npm run formato:revisar` y `npm run tipos` limpios.
- Rama `feature/eliminar-prestamo` (ya creada, sale de `main`). Nada de push ni PR hasta que Mateo lo pida.

## Review Focus

- Dos eliminaciones del mismo préstamo a la vez: una responde 200 y la otra 404; una sola fila de auditoría (Task 3).
- Eliminar justo cuando otro registra un préstamo para la misma persona nueva: el registro no debe fallar por culpa del borrado de la persona (Task 3, prueba de persona con otro préstamo).
- Motivo de solo espacios o de 501 caracteres: 400 y nada cambia (Task 3).
- Un préstamo devuelto responde 409 y conserva equipo, persona y auditoría intactos (Task 3).
- Un equipo que se eliminó y se vuelve a prestar: el equipo queda `disponible` y se puede prestar otra vez (Task 3).

---

### Task 1: Color `rl-aviso` (idea 2 de Jorge)

**Files:**
- Modify: `cliente/src/App.css` (junto a `--color-rl-peligro`, ~línea 108)
- Modify: `cliente/src/components/Modal.tsx:11`, `cliente/src/components/PildoraPrestamo.tsx:6`, `cliente/src/DetallePrestamo.tsx:112`

**Interfaces:**
- Produces: la clase de Tailwind `bg-rl-aviso` (valor `#ff8257`).

- [ ] **Step 1:** Agregar `--color-rl-aviso: #ff8257;` al bloque de colores de `App.css`.
- [ ] **Step 2:** Reemplazar cada `bg-[#ff8257]` por `bg-rl-aviso` en los tres archivos. Comprobar que no queda ninguno: `grep -rn "ff8257" cliente/src` solo muestra la línea de `App.css`.
- [ ] **Step 3:** `npm run tipos`, `npm run lint`, `npm run formato:revisar` y `npm run build -w cliente`: sin errores.
- [ ] **Step 4: Commit** `refactor: name the warning orange as the rl-aviso color`

---

### Task 2: Recargar la lista solo cuando hace falta (idea 1 de Jorge)

**Files:**
- Modify: `cliente/src/api.ts` (el caso de error de `Respuesta<T>` suma `estado: number`; `pedir` lo llena con `respuesta.status`; el error "sin respuesta" y "respuesta inesperada" llevan `estado: 0`)
- Modify: `cliente/src/prestamos.ts` (nueva función, abajo)
- Modify: `cliente/src/RegistrarPrestamo.tsx` (`enviar`, ~línea 98-117)
- Test: `cliente/pruebas/prestamos.test.ts`, `cliente/pruebas/api.test.ts`

**Interfaces:**
- Produces: `Respuesta<T>` error con `estado: number`; `listaVieja(estado: number, error: string): boolean` en `cliente/src/prestamos.ts`.

- [ ] **Step 1: Pruebas que fallan** en `prestamos.test.ts`: `listaVieja(409, 'El equipo ya no está disponible') === true`; `listaVieja(400, 'El equipo no existe') === true`; `listaVieja(400, 'La fecha prevista debe ser posterior a la salida') === false`; `listaVieja(0, 'Sin respuesta del servidor') === false`; `listaVieja(500, 'x') === false`. En `api.test.ts`: un 409 con cuerpo JSON devuelve `estado: 409`, y un fallo de red devuelve `estado: 0`.
- [ ] **Step 2:** `npm test -w cliente`: falla por funciones/campos que no existen.
- [ ] **Step 3:** Implementar `listaVieja` (409, o 400 con el mensaje exacto `'El equipo no existe'`, definido como constante exportada junto a la función) y el campo `estado` en `api.ts`.
- [ ] **Step 4:** En `RegistrarPrestamo.enviar`, tras un error: si hay `conflicto`, recargar la lista esperando el resultado (como hoy) y abrir la ventana; si no hay conflicto pero `listaVieja(...)`, mostrar el error enseguida y recargar **sin esperar** (`void cargar()`); en cualquier otro caso mostrar el error y no tocar la lista. `setEnviando(false)` antes de esperar en los dos últimos casos. Revisar que ningún caso deje desaparecer el formulario.
- [ ] **Step 5:** `npm test -w cliente` en verde; tipos, lint y formato limpios.
- [ ] **Step 6: Commit** `fix: reload the equipment list only when it may be stale`

---

### Task 3: Servidor, `DELETE /api/prestamos/:id`

**Files:**
- Modify: `servidor/src/prestamos/validacion.ts` (nueva `validarEliminacion`)
- Modify: `servidor/src/prestamos/datos.ts` (nueva `eliminarPrestamo`)
- Modify: `servidor/src/prestamos/rutas.ts` (nueva ruta)
- Test: `servidor/pruebas/prestamos/prestamos.test.ts` (bloque `describe('eliminar', ...)`; el `after` también borra `auditoria` con `accion = 'eliminar_prestamo'` de los préstamos de prueba **antes** de que se borren: como el préstamo ya no existe, filtrar por `datos->>'equipo_id'` de los equipos de prueba)

**Interfaces:**
- Produces: `validarEliminacion(cuerpo: unknown): Lectura<{ motivo: string }>`; `eliminarPrestamo(bd: ConsultaBd, id: number, motivo: string, usuarioId: number): Promise<'eliminado' | 'no-existe' | 'devuelto'>`.
- Respuestas HTTP: 200 `{ eliminado: true }` · 400 `{ error: 'Escribe el motivo' }` (vacío, solo espacios o ausente) o `'El motivo no puede pasar de 500 caracteres'` · 404 `{ error: 'El préstamo no existe' }` · 409 `{ error: 'El préstamo ya se devolvió y no se puede eliminar' }`.

- [ ] **Step 1: Pruebas que fallan** (HTTP con la base real, usando los ayudantes de la suite; cada una registra su préstamo con `POST` como hace `describe('corregir')`):
  - permisos: sin sesión 401, `usuario` 403, `encargado` y `administrador` 200.
  - eliminar deja `estadoDe(equipoId) === 'disponible'`, el `GET /:id` da 404 y hay **una** fila `eliminar_prestamo` con `usuario_id` de quien lo hizo, `motivo` recortado y `datos` con `equipo_id`, `persona`, `fecha_salida`, `fecha_prevista`, `registrado_por`.
  - motivo ausente, `''`, `'   '` y de 501 caracteres → 400, el préstamo sigue ahí y no hay auditoría.
  - préstamo devuelto (poner `fecha_devolucion` por SQL) → 409; sigue ahí, sin auditoría.
  - id inexistente → 404; id no numérico → 404 (lo da `conId`).
  - la persona sin otros préstamos ni cuenta desaparece de `persona`; si tiene otro préstamo, se conserva.
  - dos `DELETE` simultáneos (`Promise.all`) → un 200 y un 404, una sola fila de auditoría.
  - tras eliminar, el mismo equipo se puede volver a prestar (`POST` da 201).
- [ ] **Step 2:** `PGPORT=5434 npm test -w servidor` con el filtro del archivo (`node --env-file-if-exists=../.env --test pruebas/prestamos/prestamos.test.ts` desde `servidor/`): las nuevas fallan (404/ruta inexistente).
- [ ] **Step 3:** `validarEliminacion`: esquema zod con `motivo` obligatorio, recortado, 1..500, mensajes de la tabla de arriba; mismo estilo que `esquemaCorreccion`.
- [ ] **Step 4:** `eliminarPrestamo` en **una sola sentencia** con `WITH`: `borrado` (`delete from prestamo where id = $1 and fecha_devolucion is null returning id, equipo_id, persona_id, fecha_salida, fecha_prevista, registrado_por`), `libre` (`update equipo set estado = 'disponible', actualizado_en = now()` del equipo de `borrado`) y `aud` (`insert into auditoria` con `'eliminar_prestamo'`, `registro_id = id`, `$3` como motivo y `jsonb_build_object` con los datos de arriba; el nombre de la persona y de quien registró se leen uniendo `persona` y `usuario`; las fechas como texto). El `select` final devuelve `persona_id` para el siguiente paso. Si no borró nada: `buscarPrestamo` decide `'devuelto'` (existe) o `'no-existe'`. Si borró: `delete from persona where id = $1 and usuario_id is null and not exists (select 1 from prestamo where persona_id = $1)`; si falla con llave foránea (`VIOLACION_LLAVE_FORANEA` de `../errores.ts`), se ignora: significa que otro registro la acaba de usar (`registrarPrestamo` toma la fila de la persona con `on conflict ... do update`, así que no puede perderla a mitad).
- [ ] **Step 5:** La ruta `router.delete('/:id', conIdPrestamo, ...)` valida, llama a `eliminarPrestamo(bd, idDe(res), motivo, usuarioActual(res).id)` y mapea a las respuestas de **Interfaces**.
- [ ] **Step 6:** La suite completa del servidor en verde con `PGPORT=5434 npm test -w servidor`; `npm run tipos`, lint y formato limpios.
- [ ] **Step 7: Commit** `feat: delete a mistaken loan with a reason and an audit trail (#10)`

---

### Task 4: Cliente, botón y ventana de eliminar

**Files:**
- Create: `cliente/src/components/DialogoEliminarPrestamo.tsx`
- Modify: `cliente/src/DetallePrestamo.tsx` (botón y envío), `cliente/src/Prestamos.tsx` (mensaje de confirmación)
- Modify: `cliente/src/prestamos.ts` si hace falta un tipo para la marca de navegación

**Interfaces:**
- Consumes: `pedir`, `urlPrestamo(id)`, `Modal`, `Alerta`, `AreaTexto`, `Boton`, `comprobante`, `nombreDe`, `LARGO_MAX_NOTA` (todos ya existen).
- Produces: `DialogoEliminarPrestamo({ prestamo, alEnviar, alCerrar })` con `alEnviar: (motivo: string) => Promise<string | null>` (mismo contrato que `DialogoCorregir`: `null` si salió bien).

- [ ] **Step 1:** Crear el diálogo siguiendo el boceto "Eliminar préstamo con motivo": título `Eliminar este préstamo`, texto "Elimina un préstamo solo si se registró por error. Los préstamos con devolución no se pueden eliminar.", `AreaTexto` "Motivo" obligatorio con la ayuda "Obligatorio. Queda en la auditoría con tu usuario y los datos mínimos del préstamo.", botones "Conservar préstamo" (cierra) y "Eliminar préstamo" (peligro, deshabilitado mientras envía; texto "Eliminando…"). El motivo se recorta antes de enviar.
- [ ] **Step 2:** En `DetallePrestamo`, junto a "Corregir fecha o nota" y solo si `abierto`: botón de texto "Eliminar por error". Al enviar, `pedir(urlPrestamo(id), { metodo: 'DELETE', cuerpo: { motivo } })`; si falla, devuelve el error (se ve dentro de la ventana); si sale bien, `navegar('/prestamos', { state: { eliminado: <comprobante y equipo> } })`. Actualizar el comentario del encabezado del archivo (ya no falta "eliminar").
- [ ] **Step 3:** En `Prestamos.tsx`, si `useLocation().state.eliminado` existe, mostrar un aviso "Préstamo PR-… eliminado. El equipo quedó disponible." y quitar la marca del historial con `navigate(..., { replace: true, state: null })`, como hace `DetallePrestamo` con `registrado`.
- [ ] **Step 4: Verificar en el navegador** (servidor en 3100, base 5434): iniciar sesión como encargado, abrir un préstamo, abrir la ventana, intentar con motivo vacío (el navegador lo frena), eliminar con motivo, ver el aviso en la lista, ver que el equipo aparece disponible en el inventario y en `auditoria` la fila con el motivo. Probar también que un préstamo devuelto (cambiado por SQL) no muestra el botón y que, abriendo la ventana en un préstamo que otro ya eliminó, sale el error en rojo. Mostrar las capturas a Mateo.
- [ ] **Step 5:** `npm test`, `npm run tipos`, `npm run lint`, `npm run formato:revisar`, `npm run build`: todo limpio.
- [ ] **Step 6: Commit** `feat: delete-loan dialog and confirmation on the loans screen (#10)`

---

### Task 5: Manual y captura

**Files:**
- Modify: `docs/manual-inicio-sesion-y-roles.md` (sección de préstamos: la tabla de rutas, las líneas "«Registrar devolución» y «Eliminar» llegan con los Issues #11 y #10", y el conteo de pruebas), `README.md` si menciona el pendiente de "eliminar con motivo"
- Create: `docs/capturas/22-eliminar-prestamo.jpg`

- [ ] **Step 1:** En el manual: añadir `DELETE /api/prestamos/:id` con sus roles y respuestas (200 · 400 · 404 · 409), explicar en tono de tutor el **por qué** de la sentencia única, de borrar la persona sin uso y de que el 409 protege el historial; ajustar el texto del detalle y el número de pruebas de `prestamos.test.ts`.
- [ ] **Step 2:** Capturar la ventana como las 17–21 (Chrome headless por CDP a 1024x768, reducida a 800x600 JPG) y guardarla como `docs/capturas/22-eliminar-prestamo.jpg`; enlazarla en el manual.
- [ ] **Step 3:** `npm run formato:revisar` limpio.
- [ ] **Step 4: Commit** `docs: manual for deleting a loan with a reason (#10)`
