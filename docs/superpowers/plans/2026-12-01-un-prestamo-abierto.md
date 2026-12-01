# Un equipo, un préstamo abierto — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Probar con duplicados concurrentes que un equipo nunca tiene dos préstamos abiertos, y mostrar la ventana "alguien se te adelantó" (boceto 08) cuando pasa.

**Architecture:** El servidor ya garantiza la regla (una sola sentencia + índice `prestamo_abierto_uk`). Se añade al 409 el préstamo que ganó (`conflicto`), `pedir()` deja pasar el cuerpo de un error, y el formulario de registro abre una ventana sobre el `Modal` existente cuando el 409 trae `conflicto`.

**Tech Stack:** Express 5 + PostgreSQL (`pg`), React 19 + React Router 7 + Tailwind, TypeScript, pruebas con `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-01-un-prestamo-abierto-design.md`

## Global Constraints

- No se cambia el esquema (`Relevo-db/sql/01-esquema.sql`).
- El `error` del 409 sigue siendo exactamente `'El equipo ya no está disponible'`; `conflicto` es un campo **adicional** y solo aparece si el equipo tiene un préstamo abierto.
- Textos de la ventana, literales del spec: título `"{Tipo} {NN} acaba de salir"` (el nombre que da `nombreDe`), aviso `"La lista de equipos disponibles ya está actualizada."`, botones `"Ver préstamo actual"` y `"Elegir otro equipo"`, nota bajo la vista previa `"El equipo se reserva cuando confirmas. Si alguien se te adelanta, te lo diremos sin guardar nada."`.
- Revisiones del supervisor: TypeScript, Prettier, ESLint, UTC/fecha local, sin Prisma. Commits por tema, en inglés, sin marcas de agua.
- Probar la app en los puertos 3100 (API) y 5174 (cliente), nunca en 3000/5173.

## Review Focus

1. Equipo no disponible **sin** préstamo abierto (mantenimiento, de baja, o `prestado` sin préstamo por datos viejos): 409 con el mensaje simple y **sin** `conflicto`, y el formulario muestra la línea roja, no la ventana. → prueba en la Tarea 1.
2. Reloj del cliente adelantado o atrasado respecto al servidor: `creadoEn` "en el futuro" debe decir "hace unos segundos", nunca "hace -1 minutos". → prueba en la Tarea 2.
3. Un 409 cuyo `conflicto` falta o viene mal formado (otro servidor, versión vieja): el cliente cae a la línea roja sin romperse. → prueba de `leerConflicto` en la Tarea 2.
4. Cerrar la ventana con Escape, la X o un clic fuera: hace lo mismo que "Elegir otro equipo" (conserva nombre, fechas y nota; ningún equipo elegido). → comprobación en el navegador, Tarea 3.
5. "La lista de equipos disponibles ya está actualizada" tiene que ser verdad: la ventana se abre **después** de recargar la lista, y el equipo perdido ya no aparece. → comprobación en el navegador, Tarea 3.

---

### Task 1: El 409 dice quién se adelantó, y la prueba de duplicados concurrentes

**Files:**
- Modify: `servidor/src/prestamos/datos.ts` (`ResultadoRegistro`, `registrarPrestamo`, `diagnosticar`)
- Modify: `servidor/src/prestamos/rutas.ts` (rama `else` del POST)
- Test: `servidor/pruebas/prestamos/prestamos.test.ts`

**Interfaces:**
- Produces (API): `POST /api/prestamos` → 409 `{ error: 'El equipo ya no está disponible', conflicto?: { prestamoId: number; persona: string; registradoPor: string; creadoEn: string /* ISO */ } }`.
- Produces (datos.ts): `export interface Conflicto { prestamoId: number; persona: string; registradoPor: string; creadoEn: Date }` y la variante `{ problema: 'no-disponible'; conflicto?: Conflicto }` de `ResultadoRegistro`.

- [ ] **Step 1: Write the failing tests** (en el `describe` de registro, junto a "un equipo prestado, en mantenimiento o de baja da 409")

```ts
test('cinco registros a la vez del mismo equipo: uno gana y los otros cuatro ven quién', async () => {
  const equipoId = await crearEquipo();
  const cuerpos = [1, 2, 3, 4, 5].map(() => cuerpoPrestamo(equipoId));
  const respuestas = await Promise.all(
    cuerpos.map((datos) => pedir('POST', '/api/prestamos', cookies.encargado, datos)),
  );
  const ganadores = respuestas.filter((r) => r.estado === 201);
  const perdedores = respuestas.filter((r) => r.estado === 409);
  assert.equal(ganadores.length, 1, JSON.stringify(respuestas.map((r) => r.estado)));
  assert.equal(perdedores.length, 4);
  const ganador = ganadores[0].cuerpo?.prestamo as PrestamoJson;
  for (const r of perdedores) {
    assert.equal(r.cuerpo?.error, 'El equipo ya no está disponible');
    assert.deepEqual(r.cuerpo?.conflicto, {
      prestamoId: ganador.id,
      persona: ganador.persona,
      registradoPor: ganador.registradoPor,
      creadoEn: ganador.creadoEn,
    });
  }
  const { rows } = await pool.query<{ n: number }>(
    `select count(*)::int as n from prestamo where equipo_id = $1 and fecha_devolucion is null`,
    [equipoId],
  );
  assert.equal(rows[0].n, 1);
  assert.equal(await estadoDe(equipoId), 'prestado');
  for (const datos of cuerpos) {
    const esperado = datos.persona === ganador.persona ? 1 : 0;
    assert.equal(await contar('persona', 'nombre = $1', [datos.persona]), esperado);
  }
});
```

Añadir `conflicto?: { prestamoId: number; persona: string; registradoPor: string; creadoEn: string }` a la interfaz `Cuerpo` del archivo de pruebas.

En la prueba existente "un equipo prestado, en mantenimiento o de baja da 409 y nada cambia" (equipos creados por SQL, sin préstamo), añadir dentro del bucle:

```ts
assert.equal(r.cuerpo?.conflicto, undefined, estado);
```

- [ ] **Step 2: Run to verify the new test fails**

Run: `cd servidor && node --env-file-if-exists=../.env --test --test-name-pattern="cinco registros" pruebas/prestamos/prestamos.test.ts`
Expected: FAIL en `assert.deepEqual(r.cuerpo?.conflicto, …)` (llega `undefined`). Los conteos de 201/409 ya deberían cumplirse.

- [ ] **Step 3: Implement**

- `diagnosticar` lee además el préstamo abierto del equipo (`prestamo` + `persona` + `usuario` por `registrado_por`, `where equipo_id = $1 and fecha_devolucion is null`). Si existe, devuelve `{ problema: 'no-disponible', conflicto }`; si no, sigue como hoy.
- En `registrarPrestamo`, el `catch` de `VIOLACION_UNICA` deja de devolver `{ problema: 'no-disponible' }` a secas y devuelve `diagnosticar(bd, datos)`, para que ese camino también traiga `conflicto`.
- En `rutas.ts`, la rama final del POST responde `res.status(409).json({ error: 'El equipo ya no está disponible', conflicto: resultado.conflicto })` (Express omite la clave si es `undefined`). Comentario breve en `diagnosticar` sobre por qué se devuelve quién ganó.

- [ ] **Step 4: Run the loan tests**

Run: `cd servidor && node --env-file-if-exists=../.env --test pruebas/prestamos/prestamos.test.ts`
Expected: todo PASS. Repetir la prueba "cinco registros" 3 veces con `--test-name-pattern`: PASS las 3.

- [ ] **Step 5: Commit**

```bash
git add servidor/src/prestamos/datos.ts servidor/src/prestamos/rutas.ts servidor/pruebas/prestamos/prestamos.test.ts
git commit -m "feat: tell who registered first when a loan registration collides"
```

### Task 2: El cliente lee el conflicto y dice hace cuánto

**Files:**
- Modify: `cliente/src/api.ts` (`Respuesta`, `mensajeDeError`, `pedir`)
- Modify: `cliente/src/prestamos.ts`
- Test: `cliente/pruebas/api.test.ts`, `cliente/pruebas/prestamos.test.ts`

**Interfaces:**
- Produces: `export type Respuesta<T> = { ok: true; datos: T } | { ok: false; error: string; cuerpo?: unknown }` — `cuerpo` es el JSON del error tal como llegó (ausente si no era JSON o no hubo respuesta).
- Produces: en `prestamos.ts`, `export interface ConflictoPrestamo { prestamoId: number; persona: string; registradoPor: string; creadoEn: string }`, `export function leerConflicto(cuerpo: unknown): ConflictoPrestamo | null` y `export function haceCuanto(desde: string, ahora: Date = new Date()): string`.

- [ ] **Step 1: Write the failing tests**

En `api.test.ts`:

```ts
test('un error con cuerpo JSON lo deja pasar en "cuerpo"', async () => {
  responder('{"error":"El equipo ya no está disponible","conflicto":{"prestamoId":7}}', 409);
  assert.deepEqual(await pedir('/api/prestamos', { metodo: 'POST', cuerpo: {} }), {
    ok: false,
    error: 'El equipo ya no está disponible',
    cuerpo: { error: 'El equipo ya no está disponible', conflicto: { prestamoId: 7 } },
  });
});
```

Ajustar las pruebas existentes de errores con cuerpo JSON (404, 401) para que esperen también su `cuerpo`; las de 503, sin red y cuerpo no JSON siguen sin `cuerpo`.

En `prestamos.test.ts` (cliente), un `describe('conflicto al registrar', …)`:

```ts
const conflicto = { prestamoId: 7, persona: 'Diego Ruiz', registradoPor: 'Paula Herrera', creadoEn: '2026-12-01T15:00:00.000Z' };
test('leerConflicto acepta el conflicto del servidor y rechaza lo demás', () => {
  assert.deepEqual(leerConflicto({ error: 'x', conflicto }), conflicto);
  for (const cuerpo of [undefined, null, 'texto', { error: 'x' }, { conflicto: { ...conflicto, prestamoId: '7' } }, { conflicto: { ...conflicto, persona: undefined } }]) {
    assert.equal(leerConflicto(cuerpo), null, JSON.stringify(cuerpo));
  }
});
test('haceCuanto: segundos, minutos, y fecha con hora más allá de una hora', () => {
  const desde = '2026-12-01T15:00:00.000Z';
  const en = (ms: number) => new Date(Date.parse(desde) + ms);
  assert.equal(haceCuanto(desde, en(12_000)), 'hace unos segundos');
  assert.equal(haceCuanto(desde, en(-30_000)), 'hace unos segundos'); // reloj del cliente atrasado
  assert.equal(haceCuanto(desde, en(60_000)), 'hace 1 minuto');
  assert.equal(haceCuanto(desde, en(59 * 60_000)), 'hace 59 minutos');
  assert.match(haceCuanto(desde, en(2 * 3_600_000)), /^el \d{1,2} dic 2026 a las \d{2}:\d{2}$/);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd cliente && npm test`
Expected: FAIL (`cuerpo` ausente; `leerConflicto` y `haceCuanto` no existen).

- [ ] **Step 3: Implement**

- `mensajeDeError` devuelve `{ error, cuerpo? }` y `pedir` lo propaga; un 503 no lleva `cuerpo`.
- `leerConflicto`: devuelve el objeto solo si `cuerpo.conflicto` tiene `prestamoId` número y los otros tres campos texto.
- `haceCuanto`: diferencia `ahora - desde` en ms; `< 60 s` (incluido negativo) → `'hace unos segundos'`; `< 60 min` → `'hace N minuto(s)'` (singular con 1); si no → `` `el ${fechaCorta(hoyLocal(new Date(desde)))} a las ${HH}:${MM}` `` con la hora **local**, a dos cifras.

- [ ] **Step 4: Run to verify they pass**

Run: `cd cliente && npm test && npx tsc`
Expected: todo PASS, sin errores de tipos.

- [ ] **Step 5: Commit**

```bash
git add cliente/src/api.ts cliente/src/prestamos.ts cliente/pruebas/api.test.ts cliente/pruebas/prestamos.test.ts
git commit -m "feat: let the client read a loan conflict and say how long ago it happened"
```

### Task 3: La ventana "alguien se te adelantó"

**Files:**
- Modify: `cliente/src/components/Modal.tsx` (prop `tono`)
- Modify: `cliente/src/components/Controles.tsx` (variante `secundario` de `Boton`)
- Modify: `cliente/src/components/Iconos.tsx` (icono `reloj`)
- Create: `cliente/src/components/VentanaConflicto.tsx`
- Modify: `cliente/src/RegistrarPrestamo.tsx` (`enviar`, estado del conflicto, nota bajo la vista previa)

**Interfaces:**
- Consumes: `leerConflicto`, `haceCuanto`, `ConflictoPrestamo` (Tarea 2); `Respuesta.cuerpo`.
- Produces: `Modal` acepta `tono?: 'normal' | 'aviso'` (por defecto `'normal'`); `'aviso'` pinta la cabecera con el título en naranja `bg-[#ff8257]` como el boceto 08 (mismo color que el estado "tarde" del detalle).
- Produces: `export default function VentanaConflicto({ equipo, conflicto, intento, alVerPrestamo, alCerrar }: { equipo: string; conflicto: ConflictoPrestamo; intento: string; alVerPrestamo: () => void; alCerrar: () => void })`.

- [ ] **Step 1: Piezas de base**, sin cambiar el aspecto de lo que ya existe:
  - `Modal`: prop `tono` (los diálogos de equipos y de corregir siguen igual).
  - `Boton`: variante `secundario: 'border-acento bg-white text-acento hover:bg-rl-hover'` (el botón con borde del boceto 08).
  - `Iconos`: `reloj` (círculo con manecillas, mismo trazo que los demás) para la nota bajo la vista previa.

- [ ] **Step 2: Implement `VentanaConflicto`** con `Modal tono="aviso"` y `titulo={`${equipo} acaba de salir`}`:
  - Texto: `{registradoPor} la registró {haceCuanto(creadoEn)} para {persona}. Tu préstamo no se guardó, así que el equipo sigue con un solo responsable.`
  - Recuadro de dos columnas: "Registró primero" `{persona}` | "Tu intento" `{intento}` tachado (`line-through`).
  - Aviso celeste con icono de check: "La lista de equipos disponibles ya está actualizada."
  - Botones: `Boton variante="secundario"` "Ver préstamo actual" → `alVerPrestamo`; `Boton` (primario) "Elegir otro equipo" → `alCerrar`.

- [ ] **Step 3: Integrar en `RegistrarPrestamo`**
  - Estado `conflicto: { conflicto: ConflictoPrestamo; equipo: string; intento: string } | null`.
  - En `enviar`, si `!respuesta.ok`: primero `await cargar()`; luego, si `leerConflicto(respuesta.cuerpo)` no es null, guardar el conflicto (con `nombreDe(elegido)` y `persona.trim()`) y **no** poner `error`; si es null, `setError(respuesta.error)` como hoy. `setEnviando(false)` en ambos casos.
  - Renderizar `VentanaConflicto` cuando hay conflicto: `alVerPrestamo` → `navegar(`/prestamos/${prestamoId}`)`; `alCerrar` → `setConflicto(null)` y `setEquipoId(null)` (nombre, fechas y nota no se tocan).
  - Debajo del `Comprobante` de la vista previa, la nota con icono de reloj: "El equipo se reserva cuando confirmas. Si alguien se te adelanta, te lo diremos sin guardar nada."

- [ ] **Step 4: Verify** — `npm run tipos`, `npm run lint`, `npm run formato:revisar` limpios; `npm test` PASS.

- [ ] **Step 5: Verify in the browser** (API en 3100, cliente en 5174, cuenta y equipos de prueba creados por script y borrados al final):
  1. Elegir un equipo, escribir nombre, fechas y nota; registrar otro préstamo del mismo equipo por la API; pulsar "Registrar préstamo" → aparece la ventana con título naranja, nombres correctos y "hace unos segundos"; detrás, el equipo ya no está en la lista.
  2. "Elegir otro equipo" → ventana cerrada, ningún equipo elegido, nombre/fechas/nota intactos. Repetir cerrando con Escape, con la X y con clic fuera: mismo resultado.
  3. "Ver préstamo actual" → abre el detalle del préstamo ganador.
  4. Equipo pasado a `en_mantenimiento` por SQL antes de enviar → línea roja "El equipo ya no está disponible", sin ventana.
  5. Captura de pantalla de la ventana para el manual.

- [ ] **Step 6: Commit**

```bash
git add cliente/src/components/Modal.tsx cliente/src/components/Controles.tsx cliente/src/components/Iconos.tsx cliente/src/components/VentanaConflicto.tsx cliente/src/RegistrarPrestamo.tsx
git commit -m "feat: show who got there first when a loan registration collides"
```

### Task 4: Manual y verificación final

**Files:**
- Modify: `docs/manual-inicio-sesion-y-roles.md` (sección 14, Préstamos)
- Create: `docs/capturas/21-alguien-se-adelanto.jpg`

- [ ] **Step 1:** Añadir a la sección 14 un apartado "Un equipo, un préstamo abierto": por qué la regla, cómo la garantizan la sentencia única y `prestamo_abierto_uk`, la forma del 409 con `conflicto`, la prueba de cinco registros simultáneos y la ventana (con la captura 21). Añadir la captura a la línea "Capturas:".
- [ ] **Step 2: Full verification**

Run: `npm test && npm run tipos && npm run lint && npm run formato:revisar` (desde la raíz, con `relevo-db` arriba)
Expected: todas las pruebas PASS (servidor 164, cliente 36 o más), sin errores de tipos, lint ni formato.

- [ ] **Step 3: Commit**

```bash
git add docs/manual-inicio-sesion-y-roles.md docs/capturas/21-alguien-se-adelanto.jpg
git commit -m "docs: describe the one-open-loan rule and the conflict window in the manual"
```
