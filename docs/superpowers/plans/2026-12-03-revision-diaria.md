# Revisión diaria mínima y pantalla de avisos — Plan de implementación

> **Para quien lo ejecute:** USAR `superpowers:subagent-driven-development` (recomendado) o `superpowers:executing-plans` y seguirlo tarea por tarea. Los pasos llevan casilla (`- [ ]`).

**Meta:** una tarea diaria dentro del servidor que crea avisos (préstamo vencido, mantenimiento pendiente) sin duplicarlos, y una sección «Avisos» con contador para el encargado y el administrador.

**Arquitectura:** `revisar(bd)` hace una corrida completa (corrida `en_curso` → una sola sentencia que inserta todos los avisos con `on conflict do nothing` → cierra la corrida). Un reloj que despierta cada 60 s decide con una función pura (`debeRevisar`) si ya toca. `GET /api/avisos` calcula en la consulta cuáles avisos siguen siendo reales; el cliente guarda la lista en un contexto que comparten el contador de la barra lateral y la pantalla.

**Tecnología:** Express 5 + `pg` (servidor), React 19 + React Router (cliente), `node:test`, Playwright (e2e). Sin dependencias nuevas, sin cambios al esquema.

**Diseño:** `docs/superpowers/specs/2026-12-03-revision-diaria-design.md` (léelo primero).

## Restricciones globales
- Hora y zona de la revisión: las de la tabla `configuracion` (06:00, `America/Guatemala`). **«Hoy» de la revisión y de la lista = fecha en esa zona**, calculada en SQL con `now() at time zone zona_horaria`.
- Reloj: cada **60 s**. Contador del cliente: se pide al entrar, al cambiar de pantalla y cada **5 minutos**.
- Roles: `GET /api/avisos` encargado y administrador (usuario 403, sin sesión 401); `POST /api/avisos/revision` solo administrador.
- Vencido: préstamo sin devolución con `fecha_prevista` < hoy. Pendiente: equipo `disponible` o `prestado` con `proximo_mantenimiento` <= hoy.
- `REVISION_AUTOMATICA=no` apaga el reloj (encendido por defecto).
- Textos en español; commits en inglés, estilo `feat: …`, **sin** `Co-Authored-By` ni «Generated with».
- Las pruebas se corren contra mi base: `PGPORT=5434` (nunca la 5433, que es la oficial). Cada archivo de prueba del servidor usa su propia etiqueta de cuentas, y ninguna empieza igual que otra (`revision`, `avisos`).
- Antes de cada commit: `npx prettier --write .`, `npx eslint .`, `npm run tipos`.

## Review Focus (casos que el diseño implica y ninguna tarea cubriría sola)
1. Servidor reiniciado varias veces el mismo día (o tras una corrida fallida): no vuelve a revisar ni duplica → Tarea 2 (`debeRevisar`).
2. Base caída durante una corrida: la corrida queda `fallida` con su error y el reloj no tumba el servidor → Tareas 1 y 2.
3. Cambio de día en la zona (23:59 → 00:00 de Guatemala, que no es el cambio de día en UTC) → Tarea 2.
4. Préstamo cuya fecha prevista se corrigió después del aviso, o equipo que pasó a mantenimiento o baja → el aviso deja de verse → Tarea 3.
5. Aún no hay ninguna corrida: la pantalla dice «Aún no se ha revisado», no «undefined» → Tarea 4.

---

### Tarea 1: la revisión (`revisar`)

**Archivos:**
- Crear: `servidor/src/revision/revisar.ts`
- Prueba: `servidor/pruebas/revision/revisar.test.ts`

**Interfaces:**
- Produce: `interface ResultadoRevision { ejecucionId: number; prestamosVencidos: number; mantenimientosPendientes: number; avisosCreados: number }` y `async function revisar(bd: ConsultaBd): Promise<ResultadoRevision>`. Si falla, deja la corrida `fallida` con el mensaje y **vuelve a lanzar** el error original.
- Usa: `crearEquipo(bd, datos)` de `servidor/src/equipos/datos.ts` (acepta `proximoMantenimiento`), `crearUsuarioDePrueba` / `borrarUsuariosDePrueba` de `servidor/pruebas/ayudas.ts`.

- [ ] **Paso 1: escribir las pruebas que fallan** (`describe('revisar')`, base real, etiqueta de cuentas `revision`, equipos con `numeroSerie` que empieza por `prueba-revision-`).
  Preparación: un `hoy()` que lee `select (now() at time zone zona_horaria)::date::text from configuracion` (así las fechas de la prueba coinciden con las de la revisión a cualquier hora); préstamos insertados por SQL (`fecha_salida` = hoy−10, `fecha_prevista` = hoy−3 para uno vencido); `after` borra préstamos y equipos de prueba (los avisos caen por `ON DELETE CASCADE`), luego las corridas que creó la prueba solo si ya no tienen avisos, las personas y las cuentas. Las comprobaciones miran **solo las filas de la prueba** (el total de la base no es fijo).
  Pruebas:
  1. `crea el aviso de un préstamo vencido y el de un mantenimiento pendiente`: existe un aviso `prestamo_vencido` con `fecha_referencia` = la fecha prevista y `ejecucion_id` = `resultado.ejecucionId`, y uno `mantenimiento_pendiente` con `fecha_referencia` = el `proximo_mantenimiento` (hoy−2).
  2. `repetir la revisión no duplica los avisos` (la del Issue): tras dos corridas seguidas hay exactamente 1 aviso por cada uno de los dos, y siguen apuntando a la primera corrida.
  3. `no avisa de lo que no está vencido`: préstamo devuelto, préstamo que vence hoy, préstamo que vence mañana, equipo con próximo mantenimiento futuro, equipo `en_mantenimiento` y equipo `de_baja` (ambos con mantenimiento vencido) → 0 avisos de esas filas.
  4. `un equipo prestado con el mantenimiento vencido sí avisa`.
  5. `la corrida queda registrada con sus conteos`: `estado = 'correcta'`, `finalizado_en` no nulo, `avisos_creados` = cantidad de avisos con ese `ejecucion_id`, `prestamos_vencidos` y `mantenimientos_pendientes` >= 1.
  6. `una fecha prevista corregida que sigue vencida crea un aviso nuevo`: tras corregirla (otra fecha, aún pasada) y revisar, el préstamo tiene 2 avisos con fechas de referencia distintas.
  7. `una base que falla deja la corrida fallida y relanza el error`: un `bd` que delega en el pool pero rechaza con `Error('boom')` toda consulta que contenga `insert into aviso`; `revisar` rechaza con `/boom/`, y la corrida más reciente creada por la prueba tiene `estado = 'fallida'` y `error` que contiene `boom`.
  8. `dos revisiones a la vez no duplican`: `Promise.all([revisar(pool), revisar(pool)])` → 1 aviso por cada fila de la prueba.
- [ ] **Paso 2: ver que fallan.** Ejecutar: `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/revision/revisar.test.ts` — esperado: fallo por módulo inexistente.
- [ ] **Paso 3: implementar `revisar`** en `servidor/src/revision/revisar.ts`. (1) `insert into ejecucion_revision (estado) values ('en_curso') returning id`. (2) **Una sola sentencia** con CTE: `hoy` desde `configuracion`; `vencidos` y `pendientes` según las reglas de arriba; dos `insert into aviso … on conflict do nothing returning …` (sin objetivo de conflicto, para cubrir los dos índices únicos parciales); devuelve los cuatro conteos. (3) cerrar la corrida `correcta` con `finalizado_en = now()` y los conteos. En `catch`: marcar `fallida` con `mensajeDe(error)` (de `servidor/src/errores.ts`; la base exige error no vacío en una corrida fallida; si ese `update` también falla, ignorarlo) y relanzar el error original.
- [ ] **Paso 4: ver que pasan.** Mismo comando — esperado: 8 pruebas pasan.
- [ ] **Paso 5: commit.** `git add servidor/src/revision servidor/pruebas/revision && git commit -m "feat: daily review that creates avisos without duplicates (#14)"`

---

### Tarea 2: el reloj y su arranque

**Archivos:**
- Crear: `servidor/src/revision/reloj.ts`
- Modificar: `servidor/src/config.ts` (agregar `revisionAutomatica: boolean` = `entorno.REVISION_AUTOMATICA !== 'no'`), `servidor/src/index.ts` (arrancar el reloj y pararlo en `cerrar`), `.env.example` (documentar la variable)
- Prueba: `servidor/pruebas/revision/reloj.test.ts`

**Interfaces:**
- Usa: `revisar(bd)` (Tarea 1).
- Produce:
  `debeRevisar(entrada: { ahora: Date; horaRevision: string; zona: string; ultimaCorrida: Date | null }): boolean` — pura; `horaRevision` es «HH:MM» o «HH:MM:SS». Verdadero si, en `zona`, la hora local de `ahora` ya alcanzó `horaRevision` **y** `ultimaCorrida` no cae en el mismo día local que `ahora` (una corrida de cualquier estado cuenta).
  `tocaRevisar(bd: ConsultaBd, ahora: Date): Promise<boolean>` — lee `hora_revision::text` y `zona_horaria` de `configuracion` y `max(iniciado_en)` de `ejecucion_revision`, y llama a `debeRevisar`.
  `iniciarReloj(bd: ConsultaBd, opciones?: { cadaMs?: number; ahora?: () => Date }): () => void` — por defecto cada 60 000 ms; cada vuelta hace `if (await tocaRevisar(bd, ahora())) await revisar(bd)`, no se solapa con la anterior y **captura todo error** con `console.error('Revisión diaria:', mensajeDe(error))`. Devuelve la función que lo detiene.

- [ ] **Paso 1: pruebas que fallan** (sin base, salvo la última). `debeRevisar` con zona `America/Guatemala` (UTC−6, sin horario de verano) y `horaRevision = '06:00'`:
  - 2026-12-03T11:59:00Z (05:59 local), sin corridas → `false`; T12:00:00Z (06:00 local) → `true`.
  - T15:00:00Z (09:00 local), sin corridas → `true` (recuperación tras un servidor apagado).
  - T15:00:00Z con `ultimaCorrida` 2026-12-03T12:00:10Z (hoy local) → `false`; con `ultimaCorrida` 2026-12-02T12:00:00Z (ayer) → `true`.
  - Cambio de día local: `ultimaCorrida` 2026-12-03T05:30:00Z (= 2 dic 23:30 local) y `ahora` 2026-12-03T12:00:00Z → `true` (mismo día en UTC, distinto en Guatemala).
  - `ahora` 2026-12-04T05:59:00Z (= 3 dic 23:59 local) con `ultimaCorrida` 2026-12-03T12:00:00Z → `false`.
  - `iniciarReloj` con una base que rechaza toda consulta y `cadaMs: 5`: tras ~40 ms y llamar a la función de parada, no hubo excepción sin capturar y `console.error` (con `mock.method`) se llamó al menos una vez.
- [ ] **Paso 2: ver que fallan.** `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/revision/reloj.test.ts` — esperado: módulo inexistente.
- [ ] **Paso 3: implementar** `reloj.ts` (la hora y el día locales con `Intl.DateTimeFormat` y `timeZone`; sin librerías), la bandera en `config.ts`, y en `index.ts`: `const pararReloj = config.revisionAutomatica ? iniciarReloj(pool) : () => {}` y llamarlo en `cerrar()`.
- [ ] **Paso 4: ver que pasan** (mismo comando) **y que el servidor arranca:** `cd servidor && PUERTO=3101 PGPORT=5434 node --env-file-if-exists=../.env src/index.ts` imprime «Servidor de Relevo en http://localhost:3101» (detenerlo después).
- [ ] **Paso 5: commit.** `git commit -m "feat: clock that runs the daily review once a day (#14)"`

---

### Tarea 3: rutas de avisos

**Archivos:**
- Crear: `servidor/src/avisos/datos.ts`, `servidor/src/avisos/rutas.ts`
- Modificar: `servidor/src/app.ts` (`app.use('/api/avisos', crearRutasAvisos({ bd }))`)
- Prueba: `servidor/pruebas/avisos/avisos.test.ts` (mismo arnés que `servidor/pruebas/equipos/equipos.test.ts`: `crearApp`, una cuenta por rol, `iniciarSesion`, `pedir`; etiqueta `avisos`)

**Interfaces:**
- Usa: `revisar(bd)` (Tarea 1); `exigirCuentaLista`, `exigirRol` de `servidor/src/auth/middleware.ts`.
- Produce, en `datos.ts`:
  ```ts
  interface Aviso { id: number; tipo: 'prestamo_vencido' | 'mantenimiento_pendiente';
    fechaReferencia: string; diasDeRetraso: number;
    equipo: { id: number; tipo: string; numero: number };
    prestamo: { id: number; persona: string } | null }
  interface UltimaRevision { iniciadoEn: Date; estado: 'en_curso' | 'correcta' | 'fallida'; avisosCreados: number }
  interface ListaAvisos { avisos: Aviso[]; total: number; ultimaRevision: UltimaRevision | null }
  listarAvisos(bd: ConsultaBd): Promise<ListaAvisos>
  ```
  `crearRutasAvisos({ bd }: { bd: ConsultaBd }): Router`. `diasDeRetraso` = hoy (en la zona de `configuracion`) − `fecha_referencia`; las fechas viajan como texto «AAAA-MM-DD» (`::text`). Orden: `fecha_referencia` ascendente (el más atrasado primero), luego `id`. `POST /api/avisos/revision` responde `{ ejecucion: { prestamosVencidos, mantenimientosPendientes, avisosCreados } }`.

- [ ] **Paso 1: pruebas que fallan.** Los datos se crean con `crearEquipo`, SQL y `revisar(pool)` (no por la API); las comprobaciones miran solo las filas de la prueba:
  - Permisos: sin sesión `GET` y `POST` → 401; usuario `GET` → 403; encargado `GET` → 200 y `POST` → 403; administrador ambos 200.
  - Un préstamo vencido (prevista hoy−3) sale con `diasDeRetraso: 3`, `prestamo: { id, persona }` y `equipo: { id, tipo: 'laptop', numero }`; uno de mantenimiento (próximo hoy−2) sale con `diasDeRetraso: 2` y `prestamo: null`.
  - Orden: el de hoy−9 va antes que el de hoy−3.
  - Desaparecen aunque su aviso siga abierto (`resuelto_en` nulo): un préstamo **devuelto**; uno cuya **fecha prevista se corrigió** a futuro; un equipo cuyo **próximo mantenimiento se movió** al futuro; un equipo que pasó a **`en_mantenimiento`**; uno **`de_baja`**.
  - `ultimaRevision`: tras `revisar`, `estado: 'correcta'` y `iniciadoEn` es una fecha ISO válida; `total` = `avisos.length`. (El caso «ninguna corrida todavía» lo cubre el texto del cliente, Tarea 4.)
  - `POST /api/avisos/revision` (administrador): 200, los tres conteos son números, y llamarlo otra vez no agrega avisos a las filas de la prueba.
- [ ] **Paso 2: ver que fallan.** `cd servidor && PGPORT=5434 node --env-file-if-exists=../.env --test pruebas/avisos/avisos.test.ts` — esperado: 404 en las rutas.
- [ ] **Paso 3: implementar.** `listarAvisos`: dos selects unidos (`union all`) o uno con `left join`; la condición «sigue siendo real» sale de unir con `prestamo` (`fecha_devolucion is null and fecha_prevista = a.fecha_referencia and fecha_prevista < hoy`) y con `equipo` (`estado in ('disponible','prestado') and proximo_mantenimiento = a.fecha_referencia and proximo_mantenimiento <= hoy`), más `a.resuelto_en is null`. Rutas: `router.use(exigirCuentaLista(bd))`, `GET /` con `exigirRol('encargado','administrador')`, `POST /revision` con `exigirRol('administrador')`.
- [ ] **Paso 4: ver que pasan** (mismo comando) **y que no se rompió nada:** `cd .. && PGPORT=5434 npm test -w servidor` — esperado: 0 fallos.
- [ ] **Paso 5: commit.** `git commit -m "feat: list the open avisos and run the review by hand (#14)"`

---

### Tarea 4: lógica pura del cliente, ícono y navegación

**Archivos:**
- Crear: `cliente/src/avisos.ts`
- Modificar: `cliente/src/navegacion.ts` (agregar `'/avisos'` a `RutaSeccion` y a `SECCIONES`: en administrador antes de Auditoría, en encargado al final; etiqueta «Avisos», ícono `'alerta'`), `cliente/src/components/Iconos.tsx` (trazo `alerta`, un triángulo con exclamación), `cliente/src/App.tsx` (entrada `'/avisos'` en `CONTENIDO`, provisional con un marcador hasta la Tarea 5)
- Prueba: `cliente/pruebas/avisos.test.ts` (nuevo) y `cliente/pruebas/navegacion.test.ts` (actualizar)

**Interfaces:**
- Produce, en `avisos.ts` (los tipos `Aviso`, `UltimaRevision` y `ListaAvisos` son los de la Tarea 3, con `iniciadoEn: string`):
  `textoRetraso(aviso: Pick<Aviso, 'tipo' | 'diasDeRetraso' | 'fechaReferencia'>): string` · `textoContador(total: number): string` · `textoUltimaRevision(ultima: UltimaRevision | null): string` · `urlDeAviso(aviso: Pick<Aviso, 'tipo' | 'prestamo'>, rol: Rol): string`.
- Usa: `fechaCorta` de `cliente/src/formato.ts`, `fechaHora` de `cliente/src/auditoria.ts`, `Rol` de `cliente/src/useSesion.ts`.

- [ ] **Paso 1: pruebas que fallan.**
  - `textoRetraso`: vencido con 1 día → `'1 día tarde'`; con 7 → `'7 días tarde'`; mantenimiento con 0 → `'toca hoy'`; mantenimiento con fecha 2026-11-28 y 5 días → `'venció el 28 nov'`.
  - `textoContador`: 0 → `'Avisos'`; 1 → `'Avisos, 1 abierto'`; 3 → `'Avisos, 3 abiertos'`.
  - `textoUltimaRevision`: `null` → `'Aún no se ha revisado'`; con corrida contiene el texto del estado («correcta», «fallida» o «en curso») y la fecha de `fechaHora`.
  - `urlDeAviso`: vencido con `prestamo.id` 12 → `'/prestamos/12'` para cualquier rol; mantenimiento → `'/equipos'` para administrador y `'/inventario'` para encargado.
  - `navegacion`: administrador tiene `/avisos` (antes de `/auditoria`), encargado lo tiene, usuario no; `inicioDe` no cambia.
- [ ] **Paso 2: ver que fallan.** `cd cliente && node --test pruebas/avisos.test.ts pruebas/navegacion.test.ts` — esperado: fallos por módulo y rutas.
- [ ] **Paso 3: implementar** los cuatro helpers y los cambios de navegación, ícono y `App.tsx`.
- [ ] **Paso 4: ver que pasan** (mismo comando) **y** `cd .. && npm run tipos` sin errores.
- [ ] **Paso 5: commit.** `git commit -m "feat: avisos navigation, icon and text helpers (#14)"`

---

### Tarea 5: contexto, contador, pantalla de Avisos y su e2e

**Archivos:**
- Crear: `cliente/src/AvisosContexto.tsx`, `cliente/src/Avisos.tsx`, `e2e/pruebas/avisos.spec.ts`
- Modificar: `cliente/src/components/Shell.tsx` (contador junto a «Avisos»), `cliente/src/App.tsx` (envolver el `Shell` en `ProveedorAvisos`; `CONTENIDO['/avisos']` dibuja `<Avisos usuario={usuario} />`), `e2e/pruebas/ayudas.ts`, `e2e/playwright.config.ts` (el servidor arranca con `REVISION_AUTOMATICA: 'no'`)

**Interfaces:**
- Usa: `ListaAvisos`, `textoRetraso`, `textoContador`, `textoUltimaRevision`, `urlDeAviso` (Tarea 4); `useCarga` y `pedir` (existentes); `ErrorConReintento`, `Titulo`, `Boton` de `components/Controles.tsx`; `PildoraPrestamo` como modelo de la píldora (▲, no solo color).
- Produce: `ProveedorAvisos({ children })` y `useAvisosCompartidos(): { carga: Carga<ListaAvisos>; recargar: () => Promise<boolean> }`. El proveedor pide al montarse, al cambiar `useLocation().pathname` y cada `5 * 60 * 1000` ms.
- **Marcado que el e2e necesita:** cada aviso es un `<li aria-label={nombreDe(aviso.equipo)}>` dentro de un `<ul>`; el enlace de la barra lateral lleva `aria-label={textoContador(total)}` y un número naranja visible (nada si es 0); el administrador ve el botón «Revisar ahora»; tras ejecutarlo se muestra «Revisión hecha: N avisos nuevos» (singular «1 aviso nuevo»); vacío: «No hay avisos abiertos.».
- Ayudas e2e nuevas en `ayudas.ts`: `crearEquipo(request, datos?: { proximoMantenimiento?: string })`; `prestarVencido(request, equipoId: number, persona: string): Promise<number>` (como encargado, `POST /api/prestamos` con salida hace 6 días y prevista hace 2, en fechas UTC, y devuelve el id del préstamo); `devolverPrestamo(request, prestamoId: number)` (`POST /api/prestamos/:id/devolucion` con la fecha de hoy UTC).

- [ ] **Paso 1: escribir el e2e que falla** (`avisos.spec.ts`, una sola prueba larga porque comparte datos): crear por la API un equipo con préstamo vencido y otro con `proximoMantenimiento` hace 2 días; como **administrador** ir a «Avisos», pulsar «Revisar ahora» y esperar `/Revisión hecha: \d+ avisos? nuevos?/`; ver el `<li>` del equipo vencido con el nombre de la persona y `/días tarde/`, y el del equipo pendiente con `/Mantenimiento/`; el enlace «Avisos» de la barra tiene nombre `/^Avisos, \d+ abiertos?$/`; pulsar «Revisar ahora» otra vez → «Revisión hecha: 0 avisos nuevos» y cada equipo sigue con **un solo** `<li>`. Con una segunda página (`browser.newPage()`) como **encargado**: ve los dos avisos y **no** existe el botón «Revisar ahora». Devolver el préstamo por la API y recargar la página del encargado: el `<li>` del equipo vencido ya no está y el del pendiente sí.
- [ ] **Paso 2: ver que falla.** Con el cliente compilado y una base propia (`relevo_e2e` en el contenedor de la 5434; ver la sección «Pruebas» del README y `e2e/playwright.config.ts`): `npm run build` y `E2E_CANAL=chrome PGPORT=5434 PGDATABASE=relevo_e2e SEMILLA_PASSWORD_ADMINISTRADOR=… SEMILLA_PASSWORD_ENCARGADO=… SEMILLA_PASSWORD_USUARIO=… npm run e2e -- avisos` (contraseñas propias de 10+ caracteres) — esperado: falla por no encontrar el enlace «Avisos».
- [ ] **Paso 3: implementar** el contexto, la pantalla (encabezado con `Titulo`, línea de última revisión con `textoUltimaRevision`, lista, estado de carga y `ErrorConReintento`; el botón «Revisar ahora» solo si `usuario.rol === 'administrador'`, desactivado mientras corre; al terminar, `recargar()`), el contador en `Shell`, el envoltorio en `App.tsx`, las ayudas e2e y la variable del servidor en `playwright.config.ts`.
- [ ] **Paso 4: ver que pasa.** `npm run build` y el comando del paso 2 — esperado: la prueba `avisos` pasa; luego la suite completa `npm run e2e` (las 9 anteriores siguen pasando) y `npm run tipos && npx eslint .`.
- [ ] **Paso 5: mirar la pantalla en el navegador** (servidor en 3101, Vite en 5174, base de pruebas; cuenta temporal que se borra después): contador visible, lista con píldoras ▲, ancho de teléfono sin scroll horizontal.
- [ ] **Paso 6: commit.** `git commit -m "feat: avisos section with a counter in the sidebar (#14)"`

---

### Tarea 6: documentación y verificación final

**Archivos:**
- Modificar: `README.md` (sección «Revisión diaria»: ya no «pendiente»; cómo se ejecuta, `REVISION_AUTOMATICA`, `POST /api/avisos/revision`, la sección Avisos; la tabla de comandos no cambia), `Relevo-db/especificaciones.md` (quitar «La tarea programada de la revisión diaria» de «Lo que falta» y anotar que «hoy» de la revisión usa la zona de `configuracion`)

- [ ] **Paso 1: actualizar los dos documentos.**
- [ ] **Paso 2: verificar todo y mostrar la salida:** `npx prettier --check .`, `npx eslint .`, `npm run tipos`, `PGPORT=5434 npm test`, `npm run build`, la suite e2e completa (comandos de la Tarea 5), y `npm ci --dry-run` — esperado: todo limpio, 0 fallos.
- [ ] **Paso 3: commit.** `git commit -m "docs: daily review and avisos (#14)"`
- [ ] **Paso 4: dejar para el #14 la idea pendiente de Jorge** (frase en el comentario de `.github/workflows/ci.yml`, job `e2e`: las contraseñas `SEMILLA_PASSWORD_*` son solo del CI y no se reutilizan en ningún entorno real) y hacerla aquí como commit aparte: `docs: note that the CI passwords are not for real environments (#14)`.
