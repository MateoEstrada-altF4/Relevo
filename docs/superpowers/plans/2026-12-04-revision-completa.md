# Revisión diaria completa — Plan de implementación

> **Para quien lo ejecute:** USAR `superpowers:subagent-driven-development` (recomendado) o `superpowers:executing-plans` y seguirlo tarea por tarea. Los pasos llevan casilla (`- [ ]`).

**Meta:** que los avisos se marquen como resueltos al devolver y al mantener, que una revisión fallida se vea (con detalle para el administrador y en palabras simples para el encargado), y atender las tres ideas de Jorge del #14.

**Arquitectura:** la resolución va dentro de las sentencias SQL que ya devuelven un préstamo y registran un mantenimiento (todo o nada). `GET /api/avisos` decide por rol si manda el texto del error. El reloj, al empezar cada vuelta, cierra como `fallida` las corridas «en curso» viejas; `debeRevisar` deja de contar una corrida manual anterior a la hora configurada. El cliente pinta una franja según el rol.

**Tecnología:** la misma de siempre (Express 5 + `pg`, React 19, `node:test`, Playwright). Sin dependencias nuevas ni cambios al esquema.

**Diseño:** `docs/superpowers/specs/2026-12-04-revision-completa-design.md` (léelo primero).

## Restricciones globales
- Una corrida `en_curso` con más de **10 minutos** pasa a `fallida`, con `error` = «La revisión no terminó (se interrumpió)». Una de 5 minutos no se toca.
- `debeRevisar` solo cuenta como «ya revisó hoy» una corrida del mismo día local **que empezó a la hora configurada o después**.
- Un mantenimiento resuelve los avisos del equipo **solo si mueve su calendario** (el equipo no tenía último mantenimiento, o la fecha anotada es igual o posterior al último).
- El texto del error **solo** viaja al administrador; al encargado le llega `error: null`.
- La comprobación de «sigue siendo real» en `listarAvisos` **se conserva** (red de seguridad).
- Textos en español; commits en inglés, estilo `feat:` / `fix:` / `test:`, **sin** `Co-Authored-By` ni «Generated with».
- Pruebas contra mi base: `PGPORT=5434` (nunca la 5433). Cada archivo de prueba del servidor usa su propia etiqueta de cuentas y ninguna empieza igual que otra: las nuevas usan `resolucion` (ya existen `revision` y `avisos`).
- Las pruebas que crean equipos usan los ayudantes de `servidor/pruebas/ayudasRevision.ts` (números altos al azar), nunca el número automático.
- Antes de cada commit: `npx prettier --write .`, `npx eslint .`, `npm run tipos`.

## Review Focus (casos que el diseño implica y ninguna tarea cubriría sola)
1. Anotar un mantenimiento **anterior al último** no resuelve ni esconde el aviso → Tarea 2.
2. Dos devoluciones a la vez del mismo préstamo: una gana, la otra recibe 409, y el aviso se resuelve una sola vez → Tarea 2.
3. El texto técnico del error **no** aparece en ninguna parte de la respuesta del encargado → Tarea 3.
4. Una corrida «en curso» de 5 minutos no se cierra por error → Tarea 1.
5. La franja desaparece cuando la última revisión sale bien, y sin ninguna corrida no hay franja → Tarea 4.

---

### Tarea 1: el reloj cierra corridas atascadas y la manual temprana no cuenta

**Archivos:**
- Modificar: `servidor/src/revision/reloj.ts`
- Prueba: `servidor/pruebas/revision/reloj.test.ts`, `servidor/pruebas/revision/revisar.test.ts`

**Interfaces:**
- Produce: `cerrarCorridasAtascadas(bd: ConsultaBd, minutos?: number): Promise<number>` (por defecto 10; devuelve cuántas cerró). `iniciarReloj` la llama al empezar cada vuelta, antes de `tocaRevisar`. `debeRevisar` cambia de regla (misma firma).
- Usa: `revisar(bd)` de `servidor/src/revision/revisar.ts`; `mensajeDe` de `servidor/src/errores.ts`.

- [ ] **Paso 1: pruebas que fallan.**
  - `debeRevisar` (zona `America/Guatemala`, hora `06:00`, `ahora` 2026-12-03T12:00:00Z): una corrida de 2026-12-03T11:30:00Z (05:30 local) **no** cuenta → `true`; una de T11:59:59Z → `true`; una de T12:00:10Z → `false` (las que ya había siguen igual).
  - `cerrarCorridasAtascadas` (base real; inserta sus propias corridas y las borra al terminar): una `en_curso` con `iniciado_en = now() - interval '1 hour'` pasa a `estado = 'fallida'`, con `error` = «La revisión no terminó (se interrumpió)» y `finalizado_en` no nulo, y la función devuelve >= 1; una `en_curso` con `iniciado_en = now() - interval '5 minutes'` sigue `en_curso`.
  - `iniciarReloj` con una base que rechaza todo (la prueba que ya existe) sigue sin lanzar: la nueva llamada también queda dentro del `try`.
  - En `revisar.test.ts`: `después de una corrida que falló, la del día siguiente avisa lo que quedó pendiente` — un préstamo vencido; `revisar` con la base que rechaza `insert into aviso` (como la prueba que ya existe) → 0 avisos de ese préstamo; luego `debeRevisar({ ahora: <mañana 15:00Z>, horaRevision: '06:00', zona, ultimaCorrida: <iniciado_en de la fallida> })` → `true`, y un `revisar(pool)` normal crea su aviso.
- [ ] **Paso 2: ver que fallan.** `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/revision/reloj.test.ts pruebas/revision/revisar.test.ts` — esperado: falla por la función inexistente y por la regla vieja.
- [ ] **Paso 3: implementar.** `debeRevisar`: la última corrida cuenta solo si su día local es el de `ahora` **y** su hora local es >= `horaRevision`. `cerrarCorridasAtascadas`: un solo `update ejecucion_revision set estado = 'fallida', finalizado_en = now(), error = … where estado = 'en_curso' and iniciado_en < now() - make_interval(mins => $1) returning id`. En `iniciarReloj`, llamarla dentro del `try` antes de `tocaRevisar`.
- [ ] **Paso 4: ver que pasan** (mismo comando) y la suite completa del servidor: `cd .. && PGPORT=5434 npm test -w servidor` — esperado: 0 fallos.
- [ ] **Paso 5: commit.** `git commit -m "feat: the clock closes stuck runs and an early manual run no longer counts (#15)"`

---

### Tarea 2: devolver y mantener resuelven los avisos

**Archivos:**
- Modificar: `servidor/src/prestamos/datos.ts` (`devolverPrestamo`), `servidor/src/equipos/datos.ts` (`registrarMantenimiento`), `servidor/pruebas/ayudasRevision.ts` (`nuevoEquipo` acepta `ultimo?: string`)
- Prueba: `servidor/pruebas/resolucion/resolucion.test.ts` (nuevo; mismo arnés que `servidor/pruebas/avisos/avisos.test.ts`, etiqueta `resolucion`)

**Interfaces:**
- Usa: `crearAyudasRevision` y sus ayudantes (`nuevoEquipo`, `nuevoPrestamo`, `prestamoVencido`, `dia`), `revisar(pool)`; `POST /api/prestamos/:id/devolucion` (`{ fechaDevolucion }`) y `POST /api/equipos/:id/mantenimiento` (`{ fecha, descripcion }`, responde `{ equipo, mantenimiento: { id } }`), ambas como encargado.
- Produce: nada nuevo en la API; cambia lo que queda en `aviso.resuelto_en` y `aviso.mantenimiento_id`.

- [ ] **Paso 1: pruebas que fallan** (los datos con los ayudantes; los avisos con `revisar(pool)`; las acciones por la API; las comprobaciones con SQL sobre `aviso`):
  - `devolver un préstamo resuelve su aviso y no el de otro`: dos préstamos vencidos con aviso; se devuelve uno → su aviso tiene `resuelto_en` no nulo y el del otro sigue nulo.
  - `devolver dos veces a la vez resuelve una sola vez`: `Promise.all` de dos devoluciones → los estados son `[200, 409]` en algún orden, y el aviso tiene `resuelto_en` no nulo (la fecha es la misma al volver a leerla).
  - `registrar un mantenimiento resuelve el aviso del equipo y guarda cuál fue`: equipo con `proximo` hace 2 días y sin último; se registra con fecha de hoy → `resuelto_en` no nulo y `mantenimiento_id` = `mantenimiento.id` de la respuesta.
  - `anotar un mantenimiento anterior al último no resuelve el aviso`: equipo con `ultimo` hace 20 días y `proximo` hace 2; se registra uno con fecha hace 30 días → el aviso sigue abierto (`resuelto_en` nulo, `mantenimiento_id` nulo).
  - `un mantenimiento con fecha igual al último sí resuelve`.
  - Los avisos de baja y de fecha corregida los sigue cubriendo la lista (pruebas de `avisos.test.ts`, sin cambios).
- [ ] **Paso 2: ver que fallan.** `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/resolucion/resolucion.test.ts` — esperado: fallan las aserciones de `resuelto_en` (siguen nulos).
- [ ] **Paso 3: implementar.** `devolverPrestamo`: en la sentencia, un `update aviso set resuelto_en = now() where prestamo_id = $1 and resuelto_en is null`, **solo si el cierre del préstamo ocurrió** (que dependa del CTE `cierre`). `registrarMantenimiento`: en la suya, un `update aviso set resuelto_en = now(), mantenimiento_id = <el id del mantenimiento nuevo> where equipo_id = $1 and tipo = 'mantenimiento_pendiente' and resuelto_en is null`, **solo si** `objetivo.ultimo is null or $3::date >= objetivo.ultimo`. Ambos dentro de la misma sentencia (CTE), no como paso aparte.
- [ ] **Paso 4: ver que pasan** (mismo comando) y la suite del servidor completa: `cd .. && PGPORT=5434 npm test -w servidor` — esperado: 0 fallos (en especial `pruebas/prestamos` y `pruebas/equipos`).
- [ ] **Paso 5: commit.** `git commit -m "feat: returning a loan and recording a maintenance resolve their avisos (#15)"`

---

### Tarea 3: `GET /api/avisos` manda el error solo al administrador y la zona

**Archivos:**
- Modificar: `servidor/src/avisos/datos.ts`, `servidor/src/avisos/rutas.ts`
- Prueba: `servidor/pruebas/avisos/avisos.test.ts`

**Interfaces:**
- Produce (`datos.ts`): `UltimaRevision` gana `error: string | null`; `ListaAvisos` gana `zonaHoraria: string`; `listarAvisos(bd: ConsultaBd, opciones: { conErrorCompleto: boolean }): Promise<ListaAvisos>` — con `conErrorCompleto: false`, `ultimaRevision.error` es siempre `null`.
- Usa: `usuarioActual(res)` de `servidor/src/auth/middleware.ts` (su `rol`).

- [ ] **Paso 1: pruebas que fallan** (en `avisos.test.ts`; la corrida fallida la inserta la propia prueba con `iniciado_en = now() + interval '1 hour'` para que sea la más reciente, y la borra al terminar dentro de un `finally`):
  - `el administrador recibe el error completo de una corrida fallida`: `GET /api/avisos` como administrador → `ultimaRevision.estado === 'fallida'` y `ultimaRevision.error` = el texto insertado.
  - `el encargado recibe la corrida fallida pero sin el texto del error`: `ultimaRevision.estado === 'fallida'`, `error === null`, y el texto insertado **no aparece en ninguna parte del cuerpo** (`JSON.stringify(cuerpo)` no lo contiene).
  - `viaja la zona horaria`: para los dos roles, `zonaHoraria === 'America/Guatemala'` (la de `configuracion`).
  - Las pruebas de 401/403 y de la lista que ya existen siguen igual.
- [ ] **Paso 2: ver que fallan.** `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/avisos/avisos.test.ts` — esperado: fallan las tres nuevas (`error` y `zonaHoraria` indefinidos).
- [ ] **Paso 3: implementar.** `listarAvisos` lee `error` de la última corrida y `zona_horaria` de `configuracion`; si `!conErrorCompleto`, pone `error: null`. La ruta `GET /` pasa `conErrorCompleto: usuarioActual(res).rol === 'administrador'`.
- [ ] **Paso 4: ver que pasan** (mismo comando) y `cd .. && npm run tipos -w servidor` sin errores.
- [ ] **Paso 5: commit.** `git commit -m "feat: avisos list sends the review error only to the administrator (#15)"`

---

### Tarea 4: la franja de falla en la pantalla de Avisos

**Archivos:**
- Modificar: `cliente/src/avisos.ts`, `cliente/src/Avisos.tsx`
- Prueba: `cliente/pruebas/avisos.test.ts`, `e2e/pruebas/avisos.spec.ts`

**Interfaces:**
- Consume (de la Tarea 3): `UltimaRevision.error: string | null` y `ListaAvisos.zonaHoraria: string` (agregarlos a los tipos del cliente).
- Produce en `avisos.ts`: `fechaHoraEn(iso: string, zona: string): string` («3 dic 2026, 06:00»); `textoUltimaRevision(ultima: UltimaRevision | null, zona: string): string` (la firma gana `zona`); `franjaDeFalla(rol: Rol, ultima: UltimaRevision | null): { nivel: 'error' | 'aviso'; texto: string } | null`.

- [ ] **Paso 1: pruebas que fallan.**
  - `fechaHoraEn('2026-12-03T12:00:00.000Z', 'America/Guatemala')` → `'3 dic 2026, 06:00'`, y con `'UTC'` → `'3 dic 2026, 12:00'`. `textoUltimaRevision` usa esa hora y sigue diciendo `'Aún no se ha revisado'` con `null`.
  - `franjaDeFalla`: administrador con una fallida de error `'boom'` → `nivel: 'error'` y el texto contiene `'boom'` y `'Revisar ahora'`; encargado con la misma → `nivel: 'aviso'`, texto `'La última revisión falló, así que esta lista puede estar incompleta. Avisa al administrador.'` y **no** contiene `'boom'`; con `estado: 'correcta'`, `'en_curso'` o `null` → `null`.
  - e2e (`avisos.spec.ts`, dos pruebas nuevas; la respuesta de `GET **/api/avisos` se simula con `page.route` **antes** de iniciar sesión, con `avisos: []`, `total: 0`, `zonaHoraria: 'America/Guatemala'` y una corrida `fallida` con `error: 'relation "secreto" does not exist'` solo en la del administrador): el administrador ve `getByRole('alert')` con ese texto y el botón «Revisar ahora»; el encargado ve el texto simple (`getByRole('status')`) y **no** ve `secreto`.
- [ ] **Paso 2: ver que fallan.** `cd cliente && node --test pruebas/avisos.test.ts` — esperado: falla por las funciones nuevas; el e2e se corre en el paso 4.
- [ ] **Paso 3: implementar** las tres funciones y la franja en `Avisos.tsx` (encima de la línea de última revisión): `role="alert"` y color de peligro para `nivel: 'error'`, `role="status"` y color de aviso para `'aviso'`; la línea usa `textoUltimaRevision(ultima, lista.zonaHoraria)`. Actualizar la prueba vieja de `textoUltimaRevision` a la nueva firma.
- [ ] **Paso 4: ver que pasan.** `node --test pruebas/avisos.test.ts` y `cd .. && npm run tipos && npx eslint .`; luego `npm run build` y el e2e completo con una base propia (`relevo_e2e` en el contenedor de la 5434, `E2E_CANAL=chrome`, `SEMILLA_PASSWORD_*` propias; ver «Pruebas» del README) — esperado: todos pasan, incluidas las dos nuevas.
- [ ] **Paso 5: mirar la pantalla** (servidor 3101, Vite 5174, base temporal): provocar una corrida fallida con SQL y ver la franja roja (administrador) y la amarilla (encargado) en escritorio y en ancho de teléfono, sin scroll horizontal; borrar lo temporal después.
- [ ] **Paso 6: commit.** `git commit -m "feat: failure banner on the avisos screen, per role (#15)"`

---

### Tarea 5: las pruebas del servidor limpian lo que crean

**Archivos:**
- Modificar: `servidor/pruebas/ayudasRevision.ts`, `servidor/pruebas/revision/revisar.test.ts`, `servidor/pruebas/avisos/avisos.test.ts`, `servidor/pruebas/resolucion/resolucion.test.ts`

**Interfaces:**
- Produce en `ayudasRevision.ts`: `borrarCorridasDePrueba(pool: pg.Pool, ejecuciones: number[]): Promise<void>` — borra de `aviso` los de esas corridas **cuyo equipo (directo o por el préstamo) no es de prueba** (`numero_serie` nulo o que no empieza por `prueba-`), y luego borra las corridas que ya no tienen avisos. Los avisos de filas de prueba (de cualquier archivo) no se tocan: caen con su propio préstamo o equipo.

- [ ] **Paso 1: medir la línea base.** Con la base de desarrollo (5434): anotar `select count(*) from ejecucion_revision` y `select count(*) from aviso` → `antes`.
- [ ] **Paso 2: implementar** `borrarCorridasDePrueba` y reemplazar con ella las limpiezas de corridas que hoy están escritas a mano en los `after()` de los tres archivos (la de `revisar.test.ts` y la de `avisos.test.ts` y la nueva de `resolucion.test.ts`).
- [ ] **Paso 3: verificar.** Correr la suite del servidor una vez (`PGPORT=5434 npm test -w servidor`) y volver a contar → `después`. Esperado: `después == antes` para las dos tablas (las pruebas ya no dejan filas). Luego repetir la suite 10 veces seguidas: `for i in $(seq 1 10); do PGPORT=5434 npm test -w servidor | grep "^ℹ fail"; done` — esperado: `ℹ fail 0` las 10 veces.
- [ ] **Paso 4: commit.** `git commit -m "test: server tests delete the runs and avisos they create (#15)"`

---

### Tarea 6: documentación y verificación final

**Archivos:**
- Modificar: `README.md` (sección «Revisión diaria»: avisos resueltos, franja de falla por rol, corridas atascadas, la manual temprana; la lista de «Pendiente de cubrir»: quitar la repetición de la revisión sin duplicar avisos), `Relevo-db/especificaciones.md` (quitar «Resolver los avisos al devolver o mantener, y reintentar una revisión fallida (Issue #15)» de «Lo que falta»)

- [ ] **Paso 1: actualizar los documentos.**
- [ ] **Paso 2: verificar todo y mostrar la salida:** `npx prettier --check .`, `npx eslint .`, `npm run tipos`, `PGPORT=5434 npm test`, `npm run build`, la suite e2e completa y `npm ci --dry-run` — esperado: todo limpio, 0 fallos.
- [ ] **Paso 3: commit.** `git commit -m "docs: complete daily review (#15)"`
