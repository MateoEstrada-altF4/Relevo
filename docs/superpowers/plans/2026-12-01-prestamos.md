# Préstamos (Issue #8) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El encargado y el administrador registran, ven y corrigen préstamos, con navegación por direcciones (React Router).

**Architecture:** Módulo `servidor/src/prestamos/` con el mismo corte que `equipos/` (modelo, validación con zod, datos con SQL de una sola sentencia, rutas). En el cliente, React Router reparte las secciones por rol; las pantallas de préstamos usan un hook `usePrestamos` y funciones puras en `prestamos.ts` para fechas y estado.

**Tech Stack:** Node 24 + Express + pg + zod (servidor), React 19 + Vite + Tailwind 4 + `react-router` 7 (cliente), `node --test` en ambos.

**Spec:** `docs/superpowers/specs/2026-12-01-prestamos-design.md`

## Global Constraints

- El esquema de la base **no cambia** (`Relevo-db/sql/01-esquema.sql`).
- Rutas de préstamos y personas: `autenticar` → `exigirPasswordVigente` → `exigirRol('encargado', 'administrador')`.
- Fechas `DATE` viajan como texto `AAAA-MM-DD` (en SQL `::text`); nunca se convierten a `Date` de JavaScript.
- Salida: de hoy − 7 a hoy (local) en el cliente; el servidor acepta de hoy UTC − 8 a hoy UTC + 1.
- `fechaPrevista > fechaSalida` siempre. Al corregir, sin límite hacia atrás.
- La salida no puede ser anterior a la última `fecha_devolucion` del equipo (igual sí vale).
- Nota y motivo: recortados, vacío = `null`, máximo 500. Nombre de persona: recortado, espacios repetidos juntados, 1 a 100.
- Códigos: equipo inexistente 400 · equipo no disponible (prestado, en mantenimiento, de baja) 409 · salida antes de la última devolución 409 · préstamo inexistente o id no numérico 404 · corregir un devuelto 409.
- TypeScript, Prettier y ESLint limpios (`npm run tipos`, `npm run formato:revisar`, `npm run lint`). Textos de la interfaz en español.
- Pruebas del servidor contra la base 5434: `PGPORT=5434 npm test -w servidor`. Prueba manual en servidor 3200 / cliente 5175.
- Commits por tema, en inglés, **sin** `Co-Authored-By` ni "Generated with". Sin push hasta que Mateo lo pida.

## Review Focus

1. Nombre con otras mayúsculas o espacios ("  ana   PÉREZ ") → reutiliza la persona existente, no crea otra. (Task 2)
2. Registro a las 20:00 locales, cuando en UTC ya es mañana → la salida "hoy local" se acepta. (Task 1: margen de +1 día)
3. El equipo deja de estar disponible entre cargar el formulario y enviar → 409, nada cambia (ni persona nueva), y el formulario recarga los equipos. (Task 2 servidor, Task 6 cliente)
4. Doble clic en "Registrar préstamo" → un solo préstamo: el botón se desactiva mientras envía; un segundo envío recibiría 409. (Task 6)
5. `/prestamos/abc` o un id que no existe → 404 del servidor y la pantalla dice "El préstamo no existe" en vez de romperse. (Task 2, Task 7)

---

### Task 1: Modelo y validación de préstamos (servidor)

**Files:**
- Create: `servidor/src/prestamos/modelo.ts`, `servidor/src/prestamos/validacion.ts`
- Test: `servidor/pruebas/prestamos/validacion.test.ts`
- Also commit: `docs/superpowers/specs/2026-12-01-prestamos-design.md`, este plan

**Interfaces:**
- Produces (`modelo.ts`): `LARGO_MAX_NOMBRE = 100`, `LARGO_MAX_NOTA = 500`, `DIAS_ATRAS_SALIDA = 7`, `sumarDias(fecha: string, dias: number): string` (AAAA-MM-DD, aritmética en UTC), `fechaLegible(fecha: string): string` ("2026-12-03" → "3 dic 2026").
- Produces (`validacion.ts`):
  - `type DatosPrestamoNuevo = { equipoId: number; persona: string; fechaSalida: string; fechaPrevista: string; nota: string | null }`
  - `type CorreccionPrestamo = { fechaPrevista?: string; nota?: string | null; motivo: string | null }`
  - `validarPrestamoNuevo(cuerpo: unknown, hoyUtc: string): Lectura<DatosPrestamoNuevo>`
  - `validarCorreccion(cuerpo: unknown): Lectura<CorreccionPrestamo>`
  - `leerIdPrestamo(texto: string): number | null`
  - Mensajes exportados: `MENSAJE_ORDEN_FECHAS = 'La fecha prevista debe ser posterior a la salida'`, `MENSAJE_VENTANA_SALIDA = 'La salida debe ser de hoy o de los últimos 7 días'`.

- [ ] **Step 1: Write the failing tests** (`describe('validarPrestamoNuevo')`, `describe('validarCorreccion')`, `describe('leerIdPrestamo')`, con `hoyUtc = '2026-12-10'`):
  - cuerpo válido → `datos` con `persona` normalizada: `'  ana   PÉREZ '` → `'ana PÉREZ'` (solo recorta y junta espacios; no cambia mayúsculas) y `nota: '  '` → `null`.
  - `fechaSalida` `'2026-12-02'` (hoy − 8) y `'2026-12-11'` (hoy + 1) aceptadas; `'2026-12-01'` y `'2026-12-12'` → `{ error: MENSAJE_VENTANA_SALIDA }`.
  - `fechaPrevista` igual a la salida → `{ error: MENSAJE_ORDEN_FECHAS }`.
  - `'2026-02-30'` → error (fecha inexistente). `equipoId` `0`, `'3'`, `2147483648` → `{ error: 'Elige un equipo' }`.
  - persona vacía → `'Escribe quién recibe el equipo'`; 101 caracteres → `'El nombre no puede pasar de 100 caracteres'`; nota de 501 → `'La nota no puede pasar de 500 caracteres'`.
  - `validarCorreccion({})` y `({ motivo: 'x' })` → `{ error: 'No hay nada que corregir' }`; `({ nota: null })` → válido; `({ fechaPrevista: '2020-01-01' })` → válido (sin límite atrás).
  - `leerIdPrestamo('12')` → 12; `'abc'`, `'0'`, `'1.5'`, `'2147483648'` → `null`.
  - `fechaLegible('2026-12-03')` → `'3 dic 2026'`; `sumarDias('2026-12-28', 7)` → `'2027-01-04'`.

- [ ] **Step 2: Run and see them fail** — `npm test -w servidor -- --test-name-pattern=Prestamo` → FAIL (módulos inexistentes).
- [ ] **Step 3: Implement** `modelo.ts` y `validacion.ts` con zod y `leer()` de `servidor/src/validacion.ts`, al estilo de `equipos/validacion.ts`. La ventana de salida se calcula con `sumarDias(hoyUtc, -(DIAS_ATRAS_SALIDA + 1))` y `sumarDias(hoyUtc, 1)`; las fechas `AAAA-MM-DD` se comparan como texto.
- [ ] **Step 4: Run** — mismas pruebas → PASS; `npm run tipos` sin errores.
- [ ] **Step 5: Commit** — `feat: validate loan requests on the server` (incluye spec y plan).

### Task 2: Registrar, listar y ver préstamos (servidor)

**Files:**
- Create: `servidor/src/prestamos/datos.ts`, `servidor/src/prestamos/rutas.ts`
- Modify: `servidor/src/app.ts` (montar `/api/prestamos` y `/api/personas`)
- Test: `servidor/pruebas/prestamos/prestamos.test.ts` (etiqueta `'prestamos'`, equipos con `numero_serie` `'prueba-prestamos-…'`, personas `'Persona prueba prestamos …'`; en `after` borrar préstamos, equipos, personas y luego usuarios)

**Interfaces:**
- Consumes: Task 1 completo.
- Produces (`datos.ts`):
  - `interface Prestamo { id: number; equipo: { id: number; tipo: string; numero: number }; persona: string; fechaSalida: string; fechaPrevista: string; fechaDevolucion: string | null; nota: string | null; registradoPor: string; creadoEn: Date }`
  - `listarPrestamos(bd: ConsultaBd): Promise<Prestamo[]>` — abiertos primero por `fecha_prevista` asc, luego devueltos por `fecha_devolucion` desc, desempate por `id` desc.
  - `buscarPrestamo(bd, id: number): Promise<Prestamo | null>`
  - `type ResultadoRegistro = { prestamo: Prestamo } | { problema: 'no-existe' } | { problema: 'no-disponible' } | { problema: 'devuelto-despues'; fecha: string }`
  - `registrarPrestamo(bd, datos: DatosPrestamoNuevo, usuarioId: number): Promise<ResultadoRegistro>`
  - `listarPersonas(bd): Promise<string[]>` (orden alfabético)
- Produces (HTTP): `GET /api/prestamos` → `{ prestamos }` · `GET /api/prestamos/:id` → `{ prestamo }` · `POST /api/prestamos` → 201 `{ prestamo }` · `GET /api/personas` → `{ personas }`. Errores `{ error }` con los textos de Global Constraints: `'El préstamo no existe'`, `'El equipo no existe'`, `'El equipo ya no está disponible'`, y `` `Este equipo se devolvió el ${fechaLegible(fecha)}: la salida no puede ser anterior` ``.

- [ ] **Step 1: Write the failing tests:**
  - permisos: sin sesión 401 y rol `usuario` 403 en las cuatro rutas; encargado y administrador 200.
  - `POST` válido → 201; el equipo queda `prestado`; `registradoPor` = nombre de la cuenta; persona nueva creada.
  - persona existente `'Persona prueba prestamos Ana'` + `POST` con `'  persona PRUEBA prestamos   ana '` → reutiliza el mismo `persona_id` (cuenta de filas en `persona` no cambia).
  - equipo prestado, `en_mantenimiento` y `de_baja` → 409 `'El equipo ya no está disponible'`; equipo `2147483000` inexistente → 400; en los tres casos no aparece persona nueva ni cambia el equipo.
  - equipo con un préstamo devuelto el `hoy − 2` y `POST` con salida `hoy − 3` → 409 con el texto de devolución; con salida `hoy − 2` → 201.
  - `GET /api/prestamos/abc` y `/999999999` → 404; `GET /api/prestamos` trae el nuevo con `persona` y `equipo.tipo`.
  - (Hoy en pruebas: `new Date().toISOString().slice(0, 10)` y `sumarDias`.)
- [ ] **Step 2: Run** — `PGPORT=5434 npm test -w servidor` → FAIL (404 en `/api/prestamos`).
- [ ] **Step 3: Implement** `datos.ts`, `rutas.ts` (patrón `conIdEquipo` → `conIdPrestamo`; la ruta pasa `new Date().toISOString().slice(0, 10)` como `hoyUtc`) y móntalas en `app.ts`. `registrarPrestamo` es **una sola sentencia**, porque `ConsultaBd` no ofrece transacciones (lo mismo que hace `darDeBajaEquipo`):

```sql
with eq as (
  update equipo set estado = 'prestado', actualizado_en = now()
   where id = $1 and estado = 'disponible'
     and not exists (select 1 from prestamo
                      where equipo_id = $1 and fecha_devolucion > $3::date)
  returning id),
nueva as (
  insert into persona (nombre) select $2 where exists (select 1 from eq)
  on conflict ((lower(nombre))) do nothing
  returning id),
per as (
  select id from nueva
  union all
  select id from persona where lower(nombre) = lower($2)
  limit 1)
insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista, nota)
select eq.id, (select id from per), $5, $3::date, $4::date, $6 from eq
returning id
```

  Si no devuelve fila, una segunda consulta lee `estado` y `max(fecha_devolucion)::text` del equipo para elegir `no-existe`, `devuelto-despues` (si hay devolución posterior a la salida) o `no-disponible`. Un `23505` de `prestamo_abierto_uk` también es `no-disponible`.
- [ ] **Step 4: Run** — PASS, y las 130 pruebas anteriores siguen pasando.
- [ ] **Step 5: Commit** — `feat: register, list and show loans on the server`

### Task 3: Corregir un préstamo con auditoría (servidor)

**Files:**
- Modify: `servidor/src/prestamos/datos.ts`, `servidor/src/prestamos/rutas.ts`
- Test: `servidor/pruebas/prestamos/prestamos.test.ts`

**Interfaces:**
- Consumes: `CorreccionPrestamo` (Task 1), `Prestamo`, `buscarPrestamo` (Task 2).
- Produces: `type ResultadoCorreccion = { prestamo: Prestamo } | { problema: 'no-existe' | 'devuelto' | 'fechas' }`; `corregirPrestamo(bd, id: number, cambios: CorreccionPrestamo, usuarioId: number): Promise<ResultadoCorreccion>`; `PATCH /api/prestamos/:id` → 200 `{ prestamo }` · 400 · 404 · 409 `'El préstamo ya se devolvió y no se puede corregir'`.

- [ ] **Step 1: Write the failing tests:**
  - cambiar `fechaPrevista` con `motivo: 'Lo pidió el profesor'` → 200 y **una** fila en `auditoria` con `accion = 'corregir_fecha'`, `registro_id = id`, `motivo` y `datos = { fecha_prevista: { antes, despues } }`.
  - la misma fecha otra vez, o solo `nota` → 200 y **ninguna** fila nueva en la auditoría.
  - `fechaPrevista` igual o anterior a la salida → 400 `MENSAJE_ORDEN_FECHAS` y nada cambia.
  - préstamo devuelto (poner `fecha_devolucion` y `devolucion_registrada_por` por SQL) → 409; id inexistente → 404; rol `usuario` → 403.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `corregirPrestamo` como una sola sentencia: CTE que actualiza solo si `fecha_devolucion is null` (devuelve fecha anterior y nueva) e inserta en `auditoria` solo si cambió la fecha prevista. Un `23514` (`prestamo_fechas_ck`) → `'fechas'`. Sin fila: `buscarPrestamo` decide entre `no-existe` y `devuelto`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `feat: correct a loan's due date with an audit row`

### Task 4: React Router y navegación por rol (cliente)

**Files:**
- Modify: `cliente/package.json` (`npm install react-router@7 -w cliente`), `cliente/src/main.tsx` (`BrowserRouter`), `cliente/src/App.tsx`, `cliente/src/pantalla.ts`, `cliente/src/components/Shell.tsx`, `cliente/src/components/Iconos.tsx` (icono `prestamos`)
- Create: `cliente/src/navegacion.ts`
- Test: `cliente/pruebas/navegacion.test.ts`, `cliente/pruebas/pantalla.test.ts`

**Interfaces:**
- Produces:
  - `pantalla.ts`: `Pantalla = { nombre: 'cargando' } | { nombre: 'login'; vencida: boolean } | { nombre: 'cambiar-password'; usuario } | { nombre: 'con-sesion'; usuario }` (sustituye a `equipos`, `inventario` y `estado`).
  - `navegacion.ts`: `interface Seccion { ruta: string; etiqueta: string; icono: NombreIcono }`; `SECCIONES: Record<Rol, Seccion[]>` (administrador: Equipos `/equipos`, Préstamos `/prestamos`; encargado: Préstamos `/prestamos`, Inventario `/inventario`; usuario: `[]`); `inicioDe(rol: Rol): string` (`/equipos`, `/inventario`, `/`).
  - `Shell` recibe `usuario` y `children` (ya no `seccion`): dibuja `SECCIONES[usuario.rol]` con `NavLink` y `aria-current` en la activa.
- [ ] **Step 1: Write the failing tests:** `inicioDe` para los tres roles; `SECCIONES.usuario` vacío; las rutas de cada rol son las de la tabla del spec; `pantallaPara(activa(rol))` → `'con-sesion'` para los tres roles; contraseña temporal sigue en `'cambiar-password'`.
- [ ] **Step 2: Run** — `npm test -w cliente` → FAIL.
- [ ] **Step 3: Implement.** En `App`, con `'con-sesion'`: `<Routes>` con las rutas permitidas al rol (`/equipos`, `/inventario`, `/prestamos/*` según `SECCIONES`), `/` → `<Navigate to={inicioDe(rol)} replace />` (el usuario ve `PanelEstado` como hoy) y `*` → `<Navigate to="/" replace />`. Login y cambio de contraseña se dibujan sin tocar la dirección. `/prestamos/*` muestra por ahora un marcador "Préstamos" que reemplaza la Task 5.
- [ ] **Step 4: Run** → PASS; en el navegador: el administrador entra a `/equipos`, el encargado a `/inventario`, "atrás" y recargar funcionan, `/prestamos` no deja entrar al usuario.
- [ ] **Step 5: Commit** — `feat: add role-based navigation with React Router`

### Task 5: Datos y estado de préstamos + lista (cliente)

**Files:**
- Create: `cliente/src/prestamos.ts`, `cliente/src/usePrestamos.ts`, `cliente/src/Prestamos.tsx`, `cliente/src/components/PildoraPrestamo.tsx`
- Modify: `cliente/src/App.tsx` (ruta `/prestamos` → `Prestamos`)
- Test: `cliente/pruebas/prestamos.test.ts`

**Interfaces:**
- Produces (`prestamos.ts`, puro):
  - `interface Prestamo` (mismo JSON que el servidor; `creadoEn: string`).
  - `hoyLocal(ahora?: Date): string` (AAAA-MM-DD de la fecha **local**).
  - `sumarDias(fecha: string, dias: number): string`, `diasEntre(desde: string, hasta: string): number`.
  - `type EstadoPrestamo = { tipo: 'tarde'; dias: number } | { tipo: 'hoy' } | { tipo: 'quedan'; dias: number } | { tipo: 'devuelto' }`; `estadoDe(p: Pick<Prestamo, 'fechaPrevista' | 'fechaDevolucion'>, hoy: string): EstadoPrestamo`; `textoEstado(e: EstadoPrestamo): string` → `'1 día tarde'`, `'3 días tarde'`, `'Vence hoy'`, `'Queda 1 día'`, `'Quedan 4 días'`, `'Devuelto'`.
  - `coincide(p: Prestamo, busqueda: string): boolean` (equipo con `nombreDe` o persona, sin distinguir mayúsculas ni acentos).
  - `comprobante(id: number | null): string` → `'PR-0148'`, `'PR-····'` con `null`.
- Produces (`usePrestamos.ts`): `usePrestamos()` → `{ carga, prestamos, recargar }` con el mismo tipo `Carga` que `useEquipos`.
- [ ] **Step 1: Write the failing tests** de todas las funciones puras, con fechas que cruzan mes y año (`diasEntre('2026-12-30', '2027-01-02') === 3`) y `hoyLocal(new Date(2026, 11, 1, 23, 30))` → `'2026-12-01'`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** las funciones, el hook y la pantalla según el boceto 10/20: título, botón "Registrar préstamo" (`Link` a `/prestamos/nuevo`), `Buscador` "Buscar equipo o persona", tabla Equipo · Con · Sale · Vence · Estado (fechas con `fechaCorta(…, false)`), fila clicable a `/prestamos/:id`, estados de carga y error con `Reintentar`, y sin préstamos: "Todavía no hay préstamos".
- [ ] **Step 4: Run** → PASS; en el navegador, la lista muestra los préstamos creados en las pruebas manuales.
- [ ] **Step 5: Commit** — `feat: list loans with their status`

### Task 6: Registrar préstamo y confirmación (cliente)

**Files:**
- Create: `cliente/src/RegistrarPrestamo.tsx`, `cliente/src/components/Comprobante.tsx`
- Modify: `cliente/src/App.tsx` (ruta `/prestamos/nuevo`), `cliente/src/prestamos.ts`
- Test: `cliente/pruebas/prestamos.test.ts`

**Interfaces:**
- Consumes: `hoyLocal`, `sumarDias`, `comprobante`, `nombreDe`, `pedir`.
- Produces: `ventanaSalida(hoy: string): { min: string; max: string }` (hoy − 7, hoy); `fechasIniciales(hoy: string): { salida: string; prevista: string }` (hoy, hoy + 7); `Comprobante({ id, equipo, persona, entrega, fechaSalida, fechaPrevista })`; al guardar se navega a `/prestamos/:id` con `state: { registrado: true }`.
- [ ] **Step 1: Write the failing tests** de `ventanaSalida('2026-12-03')` → `{ min: '2026-11-26', max: '2026-12-03' }` y `fechasIniciales`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** según el boceto 07: fichas de equipos de `GET /api/equipos?estado=disponible`; "Recibe" con `<datalist>` de `GET /api/personas`; fechas `type="date"` con `min`/`max` (la prevista con `min = salida + 1`); nota; vista previa `Comprobante` con `PR-····`; botón desactivado mientras envía (Review Focus 4). Si no hay equipos disponibles: "No hay equipos disponibles para prestar." Un 409 se muestra con `Alerta` y vuelve a pedir los disponibles (Review Focus 3).
- [ ] **Step 4: Run** → PASS; en el navegador: registrar, ver el 409 al prestar un equipo que otra pestaña acaba de prestar.
- [ ] **Step 5: Commit** — `feat: register a loan from the client`

### Task 7: Detalle del préstamo y corrección (cliente)

**Files:**
- Create: `cliente/src/DetallePrestamo.tsx`, `cliente/src/components/DialogoCorregir.tsx`
- Modify: `cliente/src/App.tsx` (ruta `/prestamos/:id`)

**Interfaces:**
- Consumes: `Prestamo`, `estadoDe`, `textoEstado`, `Comprobante`, `Modal`, `pedir`.
- Produces: pantalla en `/prestamos/:id`. Si `location.state?.registrado`, arriba va la confirmación del boceto 09 ("Préstamo registrado", "{persona} es ahora responsable de {equipo} hasta el {fecha}", botones "Ver préstamo" (quita la marca con `navigate(…, { replace: true, state: null })`), "Registrar otro" y "Volver a préstamos").
- [ ] **Step 1: Implement** según el boceto 11 sin historial ni avisos: número grande del equipo, persona, salida, prevista, devolución ("Sin registrar"), nota, "Registrado por {registradoPor}", píldora de estado. Botón "Corregir" solo si está abierto: `DialogoCorregir` con fecha prevista (`min = salida + 1`), nota y motivo opcional → `PATCH`; al guardar, recarga el detalle. 404 → "El préstamo no existe" con enlace a la lista (Review Focus 5).
- [ ] **Step 2: Run** `npm run tipos` y `npm test -w cliente` → PASS; en el navegador: corregir la fecha y comprobar la fila de auditoría con `psql`; `/prestamos/abc` muestra el mensaje.
- [ ] **Step 3: Commit** — `feat: show a loan and correct its due date`

### Task 8: Columna "Con" en Equipos y scroll a 1024 px

**Files:**
- Modify: `servidor/src/equipos/datos.ts` (`con: string | null` en `Equipo`: persona del préstamo abierto), `servidor/pruebas/equipos/equipos.test.ts`, `cliente/src/useEquipos.ts`, `cliente/src/Equipos.tsx`

- [ ] **Step 1: Write the failing test** en `equipos.test.ts`: tras registrar un préstamo de un equipo de prueba, `GET /api/equipos/:id` trae `con` = nombre de la persona; un equipo disponible trae `con: null`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** la subconsulta en `SELECT_EQUIPO` y la columna "Con" (`—` si es `null`). Quitar el scroll horizontal a 1024 px: reducir `min-w-[760px]` o esconder columnas secundarias por debajo de `lg`, comprobando a 1024 px en el navegador.
- [ ] **Step 4: Run** → PASS. **Step 5: Commit** — `feat: show who has each equipment item`

### Task 9: Manual, capturas y verificación final

**Files:**
- Modify: `docs/manual-inicio-sesion-y-roles.md` (sección de préstamos: rutas, reglas de fechas, regla de la última devolución, auditoría)
- Create: `docs/capturas/17-prestamos.jpg`, `18-registrar-prestamo.jpg`, `19-prestamo-registrado.jpg`, `20-detalle-prestamo.jpg` (800×600, Chrome headless a 1024×768 como la 16)

- [ ] **Step 1:** Escribir la sección del manual.
- [ ] **Step 2:** Capturas.
- [ ] **Step 3: Verify** — `PGPORT=5434 npm test -w servidor`, `npm test -w cliente`, `npm run tipos`, `npm run lint`, `npm run formato:revisar` → todo en verde.
- [ ] **Step 4: Commit** — `docs: describe loans in the manual`
