# Devoluciones y listas por estado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar la devolución de un préstamo y consultar los préstamos filtrados por estado, con búsqueda y paginación en el servidor.

**Architecture:** `POST /api/prestamos/:id/devolucion` es una sola sentencia SQL (préstamo + equipo), como eliminar. `GET /api/prestamos` pasa a aceptar `estado`, `q`, `pagina` y `hoy` y devuelve una página con conteos. El cliente guarda la vista de la lista en la URL y reúne las marcas de navegación en un hook.

**Tech Stack:** Node + Express + zod + PostgreSQL (`pg`), React + react-router, Vitest. Pruebas del servidor con `PGPORT=5434`.

**Spec:** `docs/superpowers/specs/2026-12-02-devoluciones-design.md`

## Global Constraints

- Fechas de día «AAAA-MM-DD», sin zona; las cuentas con fechas en UTC (`sumarDias`).
- «Hoy»: el servidor acepta el del cliente solo dentro de ±1 día de su «hoy» UTC.
- Vencido = sin devolución y prevista **anterior** a hoy; Activo = sin devolución y prevista hoy o después; Devuelto = con `fecha_devolucion`.
- Observaciones y búsqueda: texto recortado, máx. 500 (`LARGO_MAX_NOTA`). Páginas de 20.
- Roles: encargado y administrador (como el resto de `/api/prestamos`).
- Textos de la interfaz en español; commits en inglés, sin firma de coautoría (preferencia de Mateo).
- Prettier, lint y tipos limpios al final de cada tarea (`npm run` de la raíz; ver `package.json`).

## Review Focus

- Devolver con la fecha de hoy del cliente cuando el «hoy» UTC del servidor es el día anterior o el siguiente → 200, no 400.
- Devolver un préstamo cuyo equipo ya no está `prestado` (pasó a mantenimiento) → el préstamo se cierra y el estado del equipo no se toca.
- Filtro «Vencidos» a las 23:50 locales con el servidor ya en el día siguiente → manda `hoy` y no se desplaza un día.
- `pagina=0`, `pagina=abc` o `pagina=999` → 400 la primera y la segunda; la tercera devuelve la última página.
- Búsqueda con `%`, `_` o `\` no se interpreta como comodín.

---

### Task 1: Servidor — registrar la devolución

**Files:**
- Modify: `servidor/src/prestamos/validacion.ts`, `servidor/src/prestamos/datos.ts`, `servidor/src/prestamos/rutas.ts`
- Test: `servidor/pruebas/prestamos/prestamos.test.ts`

**Interfaces:**
- Produces: `validarDevolucion(cuerpo: unknown, hoyUtc: string): Lectura<{ fechaDevolucion: string; observaciones: string | null }>` · `devolverPrestamo(bd: ConsultaBd, id: number, datos: DatosDevolucion, usuarioId: number): Promise<ResultadoDevolucion>` con `ResultadoDevolucion = { prestamo: Prestamo } | { problema: 'no-existe' | 'devuelto' | 'antes-de-salida' }` · `Prestamo` gana `observacionesDevolucion: string | null` y `devolucionRegistradaPor: string | null`.

- [ ] **Step 1: Write the failing tests** en `prestamos.test.ts` (mismo estilo que las de eliminar): `devolver deja el préstamo cerrado, el equipo disponible y guarda quién y las observaciones`, `devolver sin sesión → 401 y como usuario → 403`, `fecha futura (hoy UTC + 2) → 400`, `fecha anterior a la salida → 400 con el mensaje de orden`, `fecha inválida o cuerpo vacío → 400`, `observaciones de 501 caracteres → 400`, `ya devuelto → 409 y no cambia nada`, `inexistente → 404`, `dos devoluciones a la vez → un 200 y un 409`, `si el equipo estaba en mantenimiento, se cierra el préstamo y el equipo sigue en_mantenimiento`, `con la fecha de mañana UTC (margen) → 200`.
- [ ] **Step 2: Run** `PGPORT=5434 npm test -w servidor -- prestamos` · Expected: FAIL (ruta 404).
- [ ] **Step 3: Implement** `validarDevolucion` (zod; fecha entre sin límite inferior y `sumarDias(hoyUtc, 1)`; `observaciones` con `textoOpcional`), `devolverPrestamo` (una sentencia `with cierre as (update prestamo … where id=$1 and fecha_devolucion is null returning equipo_id), libre as (update equipo … where estado='prestado')`; `VIOLACION_CHECK` → `antes-de-salida`; si no actualizó, `buscarPrestamo` decide `no-existe` o `devuelto`) y la ruta `router.post('/:id/devolucion', conIdPrestamo, …)` con 200/400/404/409. Agregar las dos columnas nuevas a `SELECT_PRESTAMO`, `FilaPrestamo` y `aPrestamo` (join `left` a `usuario` para quien devolvió).
- [ ] **Step 4: Run** el mismo comando · Expected: PASS, y las pruebas existentes de préstamos siguen en verde.
- [ ] **Step 5: Commit** `feat: register the return of a loan (#11)`

### Task 2: Servidor — lista filtrada, buscada y paginada

**Files:**
- Modify: `servidor/src/prestamos/datos.ts`, `servidor/src/prestamos/validacion.ts`, `servidor/src/prestamos/rutas.ts`
- Test: `servidor/pruebas/prestamos/prestamos.test.ts`

**Interfaces:**
- Consumes: `hoyUtc()` de `rutas.ts`.
- Produces: `validarConsulta(query: unknown, hoyUtc: string): Lectura<ConsultaPrestamos>` con `ConsultaPrestamos = { estado: 'todos'|'activos'|'vencidos'|'devueltos'; q: string; pagina: number; hoy: string }` · `listarPrestamos(bd, consulta): Promise<PaginaPrestamos>` con `PaginaPrestamos = { prestamos: Prestamo[]; total: number; pagina: number; paginas: number; conteos: { activos: number; vencidos: number; devueltos: number } }` · `TAMANO_PAGINA = 20` en `modelo.ts`.

- [ ] **Step 1: Write the failing tests**: `cada filtro devuelve solo sus préstamos`, `prevista hoy es activo y prevista ayer es vencido`, `hoy del cliente un día distinto al UTC cambia el resultado`, `hoy fuera de ±1 día → 400`, `estado desconocido → 400`, `pagina=0 y pagina=abc → 400`, `pagina=999 devuelve la última`, `20 por página con total y paginas correctos`, `conteos ignoran la búsqueda`, `la búsqueda ignora mayúsculas y acentos (perez encuentra Pérez)`, `buscar «%» no devuelve todo`, `el orden de siempre se conserva`. Ajustar las pruebas viejas de `GET /` a la forma nueva `{ prestamos, total, … }`.
- [ ] **Step 2: Run** `PGPORT=5434 npm test -w servidor -- prestamos` · Expected: FAIL.
- [ ] **Step 3: Implement**: `validarConsulta` (zod sobre `req.query`; `hoy` por defecto el UTC y validado ±1 día; `q` recortada, máx. 500). `listarPrestamos` con un `where` armado por estado (parámetros, nunca texto interpolado), búsqueda con `translate(lower(x),'áéíóúüñ','aeiouun') like` sobre «tipo número persona», escapando `%`, `_` y `\` (el cliente y el servidor pliegan igual), `limit/offset`, un `count(*) filter (…)` para los conteos y otro para `total`; la página se limita a `paginas`.
- [ ] **Step 4: Run** el mismo comando · Expected: PASS.
- [ ] **Step 5: Commit** `feat: filter, search and paginate the loan list (#11)`

### Task 3: Cliente — tipos, URL de la lista y hook de marcas

**Files:**
- Modify: `cliente/src/prestamos.ts`, `cliente/src/usePrestamos.ts`, `cliente/src/DetallePrestamo.tsx`, `cliente/src/Prestamos.tsx`
- Create: `cliente/src/useMarcaDeNavegacion.ts`
- Test: `cliente/pruebas/prestamos.test.ts`

**Interfaces:**
- Produces: `Prestamo` con `observacionesDevolucion` y `devolucionRegistradaPor` · `type FiltroEstado = 'todos'|'activos'|'vencidos'|'devueltos'` · `interface VistaLista { estado: FiltroEstado; q: string; pagina: number }` · `vistaDesdeUrl(params: URLSearchParams): VistaLista` (valores raros → `todos`, `''`, `1`) · `urlConsulta(vista: VistaLista, hoy: string): string` (`/api/prestamos?estado=…&q=…&pagina=…&hoy=…`, sin parámetros por defecto innecesarios) · `plegar(texto: string): string` (minúsculas, sin acentos; solo para comparar en pruebas con el pliegue del servidor) · `useMarcaDeNavegacion<T>(clave: string, valido: (valor: unknown) => valor is T): [T | null, () => void]` · `usePrestamos(vista: VistaLista)` devuelve `{ carga, pagina: PaginaPrestamos | null, recargar }`.

- [ ] **Step 1: Write the failing tests**: `vistaDesdeUrl ignora estados y páginas inválidos`, `urlConsulta omite lo que está por defecto y escapa la búsqueda`, `urlConsulta incluye hoy`. Quitar `coincide` y sus pruebas (la búsqueda ya es del servidor).
- [ ] **Step 2: Run** `npm test -w cliente` · Expected: FAIL.
- [ ] **Step 3: Implement** los tipos y funciones; el hook (copia la marca a estado local y la borra del historial con `navigate(pathname, { replace: true, state: null })`); `usePrestamos` pide con `useCarga` y depende de la vista. Cambiar los tres avisos (`registrado` en el detalle, `eliminado` en la lista) al hook, sin cambiar lo que se ve.
- [ ] **Step 4: Run** `npm test -w cliente` y `npm run typecheck` · Expected: PASS.
- [ ] **Step 5: Commit** `refactor: one hook for navigation marks and a URL-based list view (#11)`

### Task 4: Cliente — filtros, búsqueda y paginación en la lista

**Files:**
- Modify: `cliente/src/Prestamos.tsx`
- Create: `cliente/src/components/FiltrosPrestamos.tsx`, `cliente/src/components/Paginacion.tsx`

**Interfaces:**
- Consumes: `vistaDesdeUrl`, `usePrestamos`, `useMarcaDeNavegacion` (Task 3).
- Produces: `FiltrosPrestamos({ activo: FiltroEstado; conteos; alElegir })` y `Paginacion({ pagina; paginas; alIr })`.

- [ ] **Step 1: Implement** la vista en `useSearchParams` (cambiar de filtro o de búsqueda vuelve a la página 1; escribir en el buscador espera ~300 ms antes de tocar la URL); filtros `Todos · Activos n · Vencidos n · Devueltos n`; paginación «Anterior / Siguiente · página x de y», oculta con una sola página; mensajes de lista vacía por filtro («No hay préstamos vencidos.»).
- [ ] **Step 2: Verify** en el navegador con el servidor en 3100/5434 (nunca 3000/5433): cada filtro, búsqueda con y sin acento, página 2, recargar conserva la vista, «atrás» vuelve al filtro anterior. Si la sesión vence, sigue funcionando el cierre de sesión del #24.
- [ ] **Step 3: Run** `npm run lint` y `npm run typecheck` · Expected: sin errores.
- [ ] **Step 4: Commit** `feat: status filters, server search and pagination on the loans screen (#11)`

### Task 5: Cliente — registrar la devolución

**Files:**
- Create: `cliente/src/components/DialogoDevolver.tsx`
- Modify: `cliente/src/DetallePrestamo.tsx`, `cliente/src/Prestamos.tsx`

**Interfaces:**
- Produces: `DialogoDevolver({ prestamo, alEnviar: (cuerpo: { fechaDevolucion: string; observaciones: string }) => Promise<string | null>, alCerrar })`.

- [ ] **Step 1: Implement** la ventana (fecha con `min` = salida y `max` = `hoyLocal()`, por defecto hoy; observaciones opcionales con `AreaTexto`) y el botón «Registrar devolución» (visible solo si está abierto). `devolver()` en el detalle: éxito → `navegar('/prestamos', { state: { devuelto: 'PR-… · Equipo 03' } })`; 404 → lista; 409 → cierra la ventana, deja el aviso y recarga; otro error → se queda en la ventana. La lista muestra «Préstamo … devuelto. El equipo quedó disponible.» con `useMarcaDeNavegacion('devuelto', …)`. El detalle de un devuelto muestra quién lo registró y las observaciones.
- [ ] **Step 2: Verify** en el navegador: devolver con hoy y con un día anterior; el equipo aparece disponible en Inventario; doble clic no envía dos veces; 409 y 404 provocados con dos pestañas.
- [ ] **Step 3: Run** `npm run lint`, `npm run typecheck`, `npm test -w cliente` · Expected: sin errores.
- [ ] **Step 4: Commit** `feat: return dialog and confirmation on the loan screens (#11)`

### Task 6: Recorrido completo, manual y revisión

**Files:**
- Modify: `servidor/pruebas/prestamos/prestamos.test.ts`, `docs/manual-inicio-sesion-y-roles.md`
- Create: `docs/capturas/23-devolver-prestamo.jpg`

- [ ] **Step 1: Write the test** `recorrido completo: prestar, ver en activos, devolver, ver en devueltos y volver a prestar el mismo equipo` (con las aserciones del diseño, incluido el equipo `disponible`).
- [ ] **Step 2: Run** `PGPORT=5434 npm test` (raíz) · Expected: todo en verde; anotar los totales.
- [ ] **Step 3: Write** la sección del manual «Devolver un equipo y consultar préstamos» (qué hace la ventana, cómo leer los filtros, qué es «vencido») y la captura 23.
- [ ] **Step 4: Run** `npm run lint`, `npm run typecheck`, `npx prettier --check .` · Expected: limpios.
- [ ] **Step 5: Commit** `docs: manual for returns and the loan filters (#11)`
