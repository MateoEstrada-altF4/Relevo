# Pruebas de permisos y concurrencia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Atender las 3 ideas de Jorge sobre la revisión diaria y añadir una matriz de permisos, pruebas de concurrencia entre operaciones distintas y un recorrido e2e (Issue #16).

**Architecture:** Dos arreglos pequeños en `servidor/src/revision/` y uno en el cliente, cada uno con su prueba. Después, tres archivos de prueba nuevos: una matriz ruta × rol en el servidor, carreras entre operaciones distintas en el servidor y un recorrido de navegador en `e2e/`.

**Tech Stack:** Node `node:test` + TypeScript, Express 5, PostgreSQL (`pg`), React, Playwright 1.65.

**Spec:** `docs/superpowers/specs/2026-12-04-permisos-concurrencia-design.md`

## Global Constraints

- Rama `feature/permisos-concurrencia`; un commit por tarea, mensaje en inglés `feat: …`/`test: …` terminando en `(#16)`. **Sin** líneas `Co-Authored-By` ni «Generated with». Sin push ni PR.
- Comentarios, textos de pantalla y nombres de pruebas en español, como el resto del proyecto.
- Las pruebas del servidor corren en paralelo contra una base compartida: usar `servidor/pruebas/ayudasRevision.ts` (números de equipo altos al azar), cuentas con `crearUsuarioDePrueba(bd, etiqueta)` con una etiqueta propia sin prefijo común con otras, y borrar lo que crean en `after()` (`borrarUsuariosDePrueba`, `borrarCorridasDePrueba`).
- El servidor no se prueba en el puerto 3000 ni en la base 5433 (son los oficiales): usar el entorno del proyecto de Mateo (3100 / 5434).
- Fechas en UTC como las valida el servidor; en pruebas de revisión usar el «hoy» de `crearAyudasRevision`.
- Cada tarea termina con `npm run lint`, `npm run formato:revisar` y `npm run tipos` limpios.
- Si la matriz o una carrera encuentran un defecto real en `servidor/src`, corregirlo en un commit aparte (`fix: …`) y anotarlo; no rediseñar permisos.

## Review Focus

- Un préstamo devuelto/eliminado entre dos peticiones simultáneas nunca produce un 5xx: solo 200/404/409/422.
- Una ruta nueva de `/api` sin candado debe hacer fallar la matriz, no pasar desapercibida.
- Una corrida de revisión cerrada como «fallida» por el reloj y terminada después por `revisar` queda `correcta` y sin `error`.
- Una cuenta de administrador con contraseña temporal pendiente recibe 403 en toda ruta de staff/administrador, pero sí puede llamar a `/api/auth/yo` y `/api/auth/cambiar-password`.
- `tocaRevisar` sin reloj de Node no cambia el comportamiento de `debeRevisar` (misma decisión con la misma hora).

---

### Task 1: `revisar` termina «correcta» aunque la hayan cerrado como fallida

**Files:**
- Modify: `servidor/src/revision/revisar.ts` (el `update` de éxito, ~línea 83)
- Modify: `servidor/src/revision/reloj.ts` (comentario de `cerrarCorridasAtascadas`)
- Test: `servidor/pruebas/revision/revisar.test.ts`

**Interfaces:**
- Consumes: `revisar(bd: ConsultaBd): Promise<ResultadoRevision>` (sin cambios de firma).
- Produces: nada nuevo; cambia solo el estado final de la fila `ejecucion_revision`.

- [ ] **Step 1: Prueba que falla** — `test('una corrida cerrada como fallida por el reloj termina «correcta» y sin error')` en `revisar.test.ts`. Se pasa a `revisar` una envoltura de `pool` cuyo `query` detecta la sentencia que contiene `'with hoy'` y, antes de delegarla, hace `update ejecucion_revision set estado='fallida', finalizado_en=now(), error='La revisión no terminó (se interrumpió)' where id = $1` con `params[0]` (solo ESA corrida; no usar `cerrarCorridasAtascadas(pool, 0)` porque cerraría corridas de otros archivos). Aserciones: la fila final tiene `estado = 'correcta'`, `error is null`, `finalizado_en` no nulo; `revisar` no lanza. Borrar la corrida con `borrarCorridasDePrueba`.
- [ ] **Step 2:** `npm test -w servidor -- --test-name-pattern="cerrada como fallida"` (si el filtro no aplica con ese script, correr `node --env-file-if-exists=../.env --test pruebas/revision/revisar.test.ts` dentro de `servidor/`). Esperado: FALLA con la violación de `ejecucion_error_ck`.
- [ ] **Step 3:** En el `update` de éxito de `revisar`, fijar también `error = null`. En `cerrarCorridasAtascadas` añadir al comentario que los 10 minutos son una estimación («una corrida legítima más lenta quedaría marcada y `revisar` la corrige al terminar»).
- [ ] **Step 4:** Misma orden. Esperado: PASA, y `npm test -w servidor` completo en verde.
- [ ] **Step 5: Commit** — `git add servidor && git commit -m "fix: a run closed as failed by the clock ends correct when revisar finishes (#16)"`

### Task 2: `tocaRevisar` usa un solo reloj (el de la base)

**Files:**
- Modify: `servidor/src/revision/reloj.ts` (`tocaRevisar` e `iniciarReloj`)
- Test: `servidor/pruebas/revision/reloj.test.ts`

**Interfaces:**
- Consumes: `debeRevisar({ ahora, horaRevision, zona, ultimaCorrida })` (sin cambios).
- Produces: `tocaRevisar(bd: ConsultaBd, ahora?: Date): Promise<boolean>`. Sin `ahora`, la hora sale de `now()` de PostgreSQL **en la misma consulta** que lee `hora_revision`, `zona_horaria` y `max(iniciado_en)` (una sola llamada a `bd.query`). `iniciarReloj` solo pasa `ahora()` cuando se le dio la opción `ahora`; sin ella, no pasa nada y manda la base.

- [ ] **Step 1: Pruebas que fallan** en `reloj.test.ts`, con un `bd` falso que cuenta llamadas a `query`:
  - `test('tocaRevisar hace una sola consulta y usa la hora de la base')`: la fila devuelta es `{ hora_revision: '06:00:00', zona_horaria: 'America/Guatemala', ultima: null, ahora: new Date('2026-12-03T12:00:00Z') }`; esperado `true` y `llamadas === 1`. Con `ahora: new Date('2026-12-03T11:59:00Z')`, esperado `false`.
  - `test('si se le da una hora, tocaRevisar usa esa y no la de la base')`: misma fila con `ahora` de la base a las 11:59Z y argumento `new Date('2026-12-03T12:00:00Z')` → `true`.
- [ ] **Step 2:** Correr `reloj.test.ts` (ver comando del Task 1). Esperado: FALLA (hoy hace 2 consultas y exige `ahora`).
- [ ] **Step 3:** Reescribir `tocaRevisar` con una consulta que devuelva `hora_revision::text`, `zona_horaria`, `(select max(iniciado_en) from ejecucion_revision) as ultima` y `now() as ahora`. Mantener las pruebas existentes de `iniciarReloj` en verde (su opción `ahora` sigue funcionando).
- [ ] **Step 4:** `reloj.test.ts` y `npm test -w servidor` completos. Esperado: PASA.
- [ ] **Step 5: Commit** — `git commit -am "fix: tocaRevisar asks the database for now() in the same query (#16)"`

### Task 3: La franja amarilla del encargado es un párrafo normal

**Files:**
- Modify: `cliente/src/Avisos.tsx` (el `<p role="status" …>` de la franja de nivel distinto de `error`, ~línea 93)
- Test: `e2e/pruebas/avisos.spec.ts` (el test «si la revisión falló, el encargado lo sabe pero no ve el detalle técnico», ~línea 88)

**Interfaces:**
- Consumes: `franjaDeFalla(...)` y su `franja.texto` (sin cambios).
- Produces: el texto de la franja sigue visible; el elemento ya no lleva `role`.

- [ ] **Step 1: Aserción que falla** en ese test e2e: el elemento que contiene el texto de la franja no tiene atributo `role` (`await expect(<localizador del texto>).not.toHaveAttribute('role', /.+/)`).
- [ ] **Step 2:** Compilar y correr solo ese test (`npm run build` y `npm run e2e -w e2e -- avisos.spec.ts`). Esperado: FALLA (hoy es `status`). Si el e2e no levanta en el equipo, anotarlo y seguir al Step 3 verificando con `npm test -w cliente` + tipos.
- [ ] **Step 3:** Quitar `role="status"` y dejar el párrafo con sus mismas clases.
- [ ] **Step 4:** Mismo comando. Esperado: PASA, y el resto de `avisos.spec.ts` sigue en verde.
- [ ] **Step 5: Commit** — `git commit -am "fix: the encargado's yellow notice is a plain paragraph (#16)"`

### Task 4: Matriz de permisos ruta × rol

**Files:**
- Create: `servidor/pruebas/permisos/matriz.test.ts`

**Interfaces:**
- Consumes: `crearApp({ pool })` de `servidor/src/app.ts`; `crearUsuarioDePrueba` / `borrarUsuariosDePrueba` de `servidor/pruebas/ayudas.ts`; el inicio de sesión por `POST /api/auth/login` (copiar el patrón de `servidor/pruebas/equipos/equipos.test.ts`).
- Produces: una tabla `RUTAS: Array<{ metodo: 'GET'|'POST'|'PATCH'|'DELETE'; ruta: string; minimo: 'publica'|'sesion'|'staff'|'administrador' }>` dentro del archivo.

Tabla esperada (verificarla leyendo cada `rutas.ts`; es el punto de partida): públicas `GET /api/salud`, `POST /api/auth/login`, `POST /api/auth/logout`; con sesión `GET /api/auth/yo`, `POST /api/auth/cambiar-password`; staff (encargado y administrador) `GET /api/avisos`, `GET /api/equipos`, `GET /api/equipos/tipos`, `GET /api/equipos/:id`, `GET /api/equipos/:id/mantenimientos`, `POST /api/equipos/:id/mantenimiento`, `POST /api/equipos/:id/mantenimiento/envio`, todas las de `/api/prestamos` y `GET /api/personas`; administrador `POST /api/avisos/revision`, `POST/PATCH/DELETE /api/equipos…`, `POST /api/equipos/:id/baja`, `GET /api/auditoria`, todas las de `/api/usuarios`.

- [ ] **Step 1: Escribir las pruebas** (corren contra la app real, sin envolturas):
  - `test('cubre todas las rutas de /api')`: recorre la pila del router de Express 5 de `crearApp` (cada capa con `route`, más las de los sub-routers montados) y compara `método + ruta` con `RUTAS`; falla indicando cuáles faltan en la tabla y cuáles sobran. Si recorrer la pila resulta frágil, comparar con una lista que se obtiene de los `.get/.post/.patch/.delete` de cada módulo `rutas.ts` — pero la prueba debe fallar al añadirse una ruta.
  - `test('sin sesión: 401 en toda ruta que no es pública')`.
  - `test('el usuario recibe 403 en staff y administrador; el encargado en administrador')`, y `test('quien tiene el rol suficiente NO recibe 401 ni 403')` (el ID inexistente `999999999` y cuerpos vacíos dan 400/404/422; lo que se afirma es solo «no 401/403» y «no 5xx»).
  - `test('con la contraseña temporal pendiente, toda ruta protegida da 403, salvo /auth/yo y /auth/cambiar-password')`, probado con una cuenta de administrador con `debeCambiarPassword: true`.
  - `test('una cuenta desactivada no entra')`: login → 401 (comprobar el código real que devuelve el servidor y usar ese).
- [ ] **Step 2:** `node --env-file-if-exists=../.env --test pruebas/permisos/matriz.test.ts` (dentro de `servidor/`). Esperado: PASA. Si una afirmación falla porque la tabla estaba mal, corregir la tabla; si falla porque **el servidor** deja pasar a quien no debe, es un hallazgo real: corregir `servidor/src` en un commit `fix:` aparte, con el 403 comprobado.
- [ ] **Step 3:** `after()` borra las cuentas con `borrarUsuariosDePrueba(pool, 'matriz')` y cierra el pool.
- [ ] **Step 4:** `npm test -w servidor` completo, lint, formato y tipos.
- [ ] **Step 5: Commit** — `git add servidor && git commit -m "test: role by route permission matrix (#16)"`

### Task 5: Concurrencia entre operaciones distintas

**Files:**
- Create: `servidor/pruebas/concurrencia/cruzada.test.ts`

**Interfaces:**
- Consumes: `crearApp`, `crearAyudasRevision(pool, usuarioId, { serie, persona })` y `borrarCorridasDePrueba` de `ayudasRevision.ts`, `revisar(bd)`, el inicio de sesión de las pruebas existentes. Rutas: `PATCH /api/prestamos/:id` (corregir), `POST /api/prestamos/:id/devolucion`, `DELETE /api/prestamos/:id` (cuerpo `{ motivo }`), `POST /api/equipos/:id/mantenimiento`, `POST /api/equipos/:id/baja` (cuerpo `{ motivo }`).
- Produces: nada.

Cada escenario repite **10 rondas**, cada ronda con equipo y préstamo nuevos, lanzando las dos operaciones con `Promise.all`. Invariantes comunes: ninguna respuesta es 5xx; cada estado final es uno de los permitidos; las filas de `auditoria` de la ronda coinciden con las operaciones que respondieron 2xx.

- [ ] **Step 1: Escribir los 4 escenarios**
  - `test('devolver y corregir a la vez: queda devuelto una sola vez y la fecha es válida')`: el préstamo termina con `fecha_devolucion` no nula exactamente una vez; la `fecha_prevista` es la original o la corregida.
  - `test('corregir y eliminar a la vez: o queda eliminado o queda corregido, nunca a medias')`: si el DELETE dio 200, el préstamo no existe y el PATCH dio 200 o 404; si el PATCH ganó y el DELETE dio 200, no queda auditoría huérfana sin su préstamo.
  - `test('revisar y devolver a la vez: la lista de avisos no muestra lo ya devuelto')`: tras ambas, `GET /api/avisos` (como administrador) no contiene un aviso abierto de ese préstamo. No se afirma sobre la fila en la base: hay una carrera rara conocida que deja el aviso viejo abierto y la lista lo esconde.
  - `test('mantenimiento y baja a la vez: el equipo termina de baja y coherente')`: el equipo queda `de_baja`; el mantenimiento se guardó o la petición respondió un 4xx explicativo; nunca 5xx.
- [ ] **Step 2:** `node --env-file-if-exists=../.env --test pruebas/concurrencia/cruzada.test.ts` (dentro de `servidor/`). Esperado: PASA. Un 5xx o un estado fuera de lo permitido es un defecto real: corregirlo en `servidor/src` en un commit `fix:` aparte.
- [ ] **Step 3:** Repetir el archivo 3 veces seguidas y, después, con `npm test -w servidor` completo, para descartar que dependa del orden o de la carga.
- [ ] **Step 4:** Lint, formato y tipos.
- [ ] **Step 5: Commit** — `git add servidor && git commit -m "test: concurrency between different operations (#16)"`

### Task 6: Recorrido e2e en el navegador

**Files:**
- Create: `e2e/pruebas/recorrido.spec.ts`
- Modify: `e2e/pruebas/ayudas.ts` solo si hace falta un auxiliar (por ejemplo, `iniciarSesion` ya existe; no duplicarlo)

**Interfaces:**
- Consumes: `iniciarSesion(page, rol)`, `diaUtc(n)` y los nombres de `NOMBRE_DE` de `e2e/pruebas/ayudas.ts`. Las etiquetas de la interfaz salen de `cliente/src/Equipos.tsx` («Nuevo equipo»), `FormularioEquipo.tsx`, `RegistrarPrestamo.tsx`, `DetallePrestamo.tsx` («Corregir fecha o nota», «Eliminar por error», «Registrar devolución») y `Auditoria.tsx`: leerlas antes de escribir los localizadores.
- Produces: nada.

- [ ] **Step 1: Escribir `test('el recorrido completo: crear, consultar, corregir, eliminar con motivo y devolver')`** (un solo test largo, como `prestamos.spec.ts`; datos con `randomUUID().slice(0, 8)` para no chocar con otros tests):
  1. Administrador: `Equipos` → «Nuevo equipo» → crea un equipo con número de serie único; aparece en la lista.
  2. Encargado (sesión nueva en otro contexto): registra un préstamo del equipo a una persona; consulta su detalle y ve a la persona.
  3. Corrige la fecha prevista o la nota; el detalle muestra el valor nuevo.
  4. «Eliminar por error» con un motivo; vuelve a la lista con el aviso y el préstamo ya no está.
  5. Registra otro préstamo del mismo equipo (prueba que quedó libre) y lo devuelve; el inventario lo muestra «Disponible».
  6. Administrador: en Auditoría ve la corrección y la eliminación, y el motivo escrito.
  7. Usuario: inicia sesión y no tiene enlaces a Préstamos ni a Equipos; al abrir `/prestamos` no ve la lista.
- [ ] **Step 2:** `npm run build` y `npm run e2e -w e2e -- recorrido.spec.ts`. Esperado: PASA (con la base, el CI de Mateo usa `SEMILLA_PASSWORD_*`; ver `e2e/playwright.config.ts`). Si se cuelga, matar procesos en 3200 y 4173 y repetir.
- [ ] **Step 3:** Correr toda la suite: `npm run e2e`. Esperado: 14 de 14 (los 13 anteriores más este), dos veces seguidas.
- [ ] **Step 4:** Lint, formato (incluye `e2e`) y tipos.
- [ ] **Step 5: Commit** — `git add e2e && git commit -m "test: full end-to-end journey for a loan (#16)"`

### Task 7: Verificación final y documentación

**Files:**
- Modify: `README.md` / `docs/planificacion.md` solo si mencionan cuántas pruebas hay o marcan el #16 como pendiente.

- [ ] **Step 1:** Desde una instalación limpia (`npm ci`): `npm run lint`, `npm run formato:revisar`, `npm run tipos`, `npm run build`, `npm test` y `npm run e2e`. Mostrar la salida y los conteos.
- [ ] **Step 2:** Actualizar la documentación del punto anterior si aplica.
- [ ] **Step 3: Commit** — `git commit -am "docs: note the permission and concurrency tests (#16)"` (omitir si no hubo cambios).
