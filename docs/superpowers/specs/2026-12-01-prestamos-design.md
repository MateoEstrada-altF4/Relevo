# Diseño: préstamos (crear, ver y corregir) — Issue #8

## Por qué

Relevo existe para saber **quién tiene cada equipo y hasta cuándo**. Hasta ahora solo hay inventario; el préstamo es el corazón de la aplicación. Este Issue pone la base sobre la que se apoyan los siguientes: la regla de un préstamo abierto por equipo (#9), eliminar con motivo (#10), devoluciones y listas por estado (#11) y la revisión diaria de vencidos (#14, #15).

## Objetivos

- El **encargado** y el **administrador** registran un préstamo: equipo disponible, quién lo recibe, fecha de salida, fecha prevista de devolución y una nota opcional.
- Ven la **lista** de préstamos y el **detalle** de cada uno.
- **Corrigen** la fecha prevista y la nota de un préstamo abierto. Cambiar la fecha deja una fila `corregir_fecha` en la auditoría.
- La fecha prevista siempre es **posterior** a la de salida (lo valida el cliente para avisar, el servidor para decidir y la base como última barrera: `prestamo_fechas_ck`).
- Registrar un préstamo pasa el equipo a `prestado` **en la misma transacción**: o pasan las dos cosas, o ninguna.
- La app gana **navegación con direcciones** (React Router), que usarán todas las pantallas futuras.

## No objetivos (otros Issues)

- Prueba de concurrencia y pantalla "alguien se te adelantó" (#9). Aquí, si el equipo ya no está disponible, basta con un 409 y un mensaje en el formulario.
- Eliminar un préstamo (#10).
- Registrar la devolución y los filtros Activos / Vencidos / Devueltos (#11).
- Pantalla de Inicio, Avisos, ficha del equipo, historial del préstamo.
- Cambiar el equipo o la persona de un préstamo: si se registró mal, se elimina (#10) y se registra de nuevo.

## Anti-objetivos (fallaría aunque "funcione")

- Que un equipo quede `prestado` sin préstamo abierto, o con un préstamo abierto y `disponible`.
- Dos personas distintas para el mismo nombre escrito con otras mayúsculas ("ana pérez" y "Ana Pérez").
- Que "hoy" dependa de la hora UTC del servidor: un préstamo registrado a las 20:00 no puede salir con la fecha de mañana.
- Que el usuario (rol `usuario`) vea o cambie préstamos: 403.

## Restricciones

- Esquema ya fijado en `Relevo-db/sql/01-esquema.sql` (no se cambia): `prestamo`, `persona` (nombre único sin distinguir mayúsculas, `usuario_id` opcional), `equipo.estado`, `auditoria` (acción `corregir_fecha` ya prevista).
- Mismo estilo que `servidor/src/equipos/`: `rutas.ts`, `datos.ts`, `validacion.ts` (zod), `modelo.ts`; errores de base respondidos por `manejarErrores` (503).
- Fechas `DATE` viajan como texto `AAAA-MM-DD`, igual que en equipos. La base trabaja en UTC; las fechas de día las elige el cliente con la fecha **local**.
- Revisiones anteriores: TypeScript, Prettier, ESLint, UTC, pruebas con `node --test`. Sin Prisma.
- Las pantallas siguen el boceto (`Documents/Relevo-mockups`: 07, 09, 10, 11, 20) con los colores del rol.

## Enfoques considerados (navegación del cliente)

| Enfoque | A favor | En contra |
|---|---|---|
| Estado en React, sin URL | Sin dependencias, parecido a lo actual | Recargar vuelve al inicio, "atrás" sale de la app, no hay enlaces a un préstamo |
| **React Router (elegido)** | Cada vista tiene su dirección; "atrás", recargar y enlaces funcionan; librería estándar | Una dependencia nueva y reordenar `App.tsx` |
| Mini-router propio con `#` | Sin dependencias | Reinventar algo que existe y mantenerlo a mano |

Mateo eligió React Router porque el proyecto tendrá muchas pantallas más (Avisos, Cuentas, Auditoría) y todas usarán esta base.

## Decisiones tomadas en la conversación

- **Editar = corregir** la fecha prevista y la nota (opción A). Solo en préstamos abiertos.
- **React Router** para la navegación.
- **Fecha de salida en el pasado: hasta 7 días atrás**, para poder anotar tarde un préstamo real. **Regla añadida:** la salida no puede ser anterior a la última devolución de ese equipo, para que el historial de un equipo nunca diga que estuvo con dos personas a la vez (el índice `prestamo_abierto_uk` solo protege los préstamos *abiertos*). Lo que nunca se anotó, el sistema no puede saberlo: si alguien intenta registrar un equipo que ya tiene préstamo abierto, el 409 es la señal para resolverlo en persona.

## Diseño

### Servidor: `servidor/src/prestamos/`

Todas las rutas: `autenticar` (401) → `exigirPasswordVigente` (403) → `exigirRol('encargado', 'administrador')` (403).

| Ruta | Qué hace | Respuestas |
|---|---|---|
| `GET /api/prestamos` | Lista todos los préstamos: id, equipo (tipo y número), persona, fechas, devolución. Orden: abiertos primero por fecha prevista ascendente, luego devueltos del más reciente al más antiguo | 200 |
| `GET /api/prestamos/:id` | Detalle: lo anterior más nota, quién lo registró y cuándo | 200 · 404 |
| `POST /api/prestamos` | Registra. Cuerpo: `equipoId`, `persona` (nombre), `fechaSalida`, `fechaPrevista`, `nota?` | 201 con el préstamo · 400 · 409 |
| `PATCH /api/prestamos/:id` | Corrige `fechaPrevista` y/o `nota` | 200 · 400 · 404 · 409 si ya fue devuelto |
| `GET /api/personas` | Nombres existentes, para sugerirlos en "Recibe" | 200 |

**Registrar (una transacción):**
1. Buscar la persona por `lower(nombre)`; si no existe, crearla (respetando cómo la escribieron). El nombre se recorta y los espacios repetidos se juntan; 1 a 100 caracteres.
2. Pasar el equipo de `disponible` a `prestado` **solo si estaba disponible** (`... WHERE estado = 'disponible'`). Si no cambia ninguna fila, distinguir: el equipo no existe → **400** "El equipo no existe" (el dato inválido viene en el cuerpo, igual que un tipo inexistente en equipos); existe pero está `prestado`, `en_mantenimiento` o `de_baja` → **409** "El equipo ya no está disponible".
3. Comprobar que `fechaSalida` no es anterior a la última `fecha_devolucion` de ese equipo. Si lo es → **409** con la fecha, por ejemplo "La Laptop 09 se devolvió el 3 dic: la salida no puede ser anterior".
4. Insertar el préstamo con `registrado_por` = cuenta de la sesión.
Si algo falla, no queda nada: ni persona nueva, ni equipo cambiado. El índice `prestamo_abierto_uk` sigue siendo la última barrera (un choque con él también es 409).

**Corregir:** solo si `fecha_devolucion` es nula. Si cambia la fecha prevista, en la misma transacción se inserta en `auditoria` `accion = 'corregir_fecha'`, `registro_id = id del préstamo`, `datos = { "fecha_prevista": { "antes": …, "despues": … } }` y el `motivo` si lo enviaron (opcional). Cambiar solo la nota no se audita. `actualizado_en = now()`.

**Validación (zod):** fechas `AAAA-MM-DD` reales; `fechaPrevista > fechaSalida`. La salida va de **hoy − 7 días a hoy**, en la fecha local de quien registra. El servidor no conoce esa zona, así que acepta un día de margen a cada lado del día UTC (de hoy UTC − 8 a hoy UTC + 1) y el cliente limita el campo a la ventana local exacta. Al **corregir**, la nueva fecha prevista no tiene límite hacia atrás: basta con que sea posterior a la salida (corregir sirve para arreglar registros). Nota y motivo: texto recortado, vacío = nulo, máximo 500.

### Cliente

**Rutas** (`react-router`, modo declarativo con `BrowserRouter`):

| Dirección | Administrador | Encargado | Usuario |
|---|---|---|---|
| `/` | → `/equipos` | → `/inventario` | pantalla de estado (como hoy) |
| `/equipos` | Equipos | → `/inventario` | → `/` |
| `/inventario` | → `/equipos` | Inventario | → `/` |
| `/prestamos` | Lista | Lista | → `/` |
| `/prestamos/nuevo` | Formulario | Formulario | → `/` |
| `/prestamos/:id` | Detalle | Detalle | → `/` |
| otra | → `/` | → `/` | → `/` |

Sin sesión o con contraseña temporal se dibuja el login o el cambio de contraseña **sin cambiar la dirección**: al entrar, la persona llega a donde quería ir. `pantallaPara()` sigue decidiendo esos casos; el resto lo decide el enrutador.

**Barra lateral** (`Shell`): enlaces reales con la sección activa resaltada. Administrador: Equipos, Préstamos. Encargado: Préstamos, Inventario.

**Lista** (boceto 10/20): columnas Equipo, Con, Sale, Vence, Estado; buscador por equipo o persona (filtra en el cliente, como en Equipos); botón "Registrar préstamo". Clic en una fila → detalle. Estado calculado en el cliente con la fecha local: "N días tarde", "Vence hoy", "Queda 1 día" / "Quedan N días", "Devuelto". Es una función pura con pruebas.

**Formulario** (boceto 07): equipos disponibles como fichas (de `GET /api/equipos?estado=disponible`, que el encargado ya puede leer); "Recibe" con sugerencias de `GET /api/personas` (`<datalist>`); fecha de salida (hoy local por defecto, entre hace 7 días y hoy); fecha prevista (salida + 7 días por defecto, posterior a la salida); nota. Vista previa del comprobante con "PR-····" hasta guardar. Si no hay equipos disponibles, se dice y no se muestra el formulario. Un 409 se muestra en el formulario y recarga los equipos disponibles.

**Confirmación** (boceto 09): tras guardar se navega a `/prestamos/:id` con una marca de "recién registrado" (estado de navegación), que muestra el comprobante y "Ver préstamo", "Registrar otro", "Volver a préstamos". Al recargar se ve el detalle normal.

**Detalle** (boceto 11, sin historial ni avisos): número grande del equipo, persona, fechas, estado, nota, quién lo registró. Botón "Corregir" (abre ventana con fecha prevista, nota y motivo opcional) solo si está abierto. Sin "Registrar devolución" ni "Eliminar" hasta sus Issues.

**Equipos (administrador):** la columna "Con" muestra la persona del préstamo abierto (el boceto ya la tiene; el servidor la añade a `GET /api/equipos`). Se corrige de paso el scroll horizontal de la tabla a 1024 px.

### Pruebas

- Servidor (`node --test`, base real como las demás): permisos por rol (401/403 en todas las rutas); registrar crea persona nueva y reutiliza una existente sin distinguir mayúsculas; el equipo queda `prestado`; equipo inexistente → 400; equipo prestado, en mantenimiento o de baja → 409 y nada cambia (ni persona nueva); salida fuera de la ventana de 7 días o fechas incoherentes → 400; salida anterior a la última devolución del equipo → 409; corregir fecha deja una sola fila de auditoría con antes/después; corregir un préstamo devuelto → 409; la nota sola no audita.
- Cliente: estado y días restantes, valores por defecto de fechas, rutas permitidas por rol.
- Manual en el navegador con capturas en `docs/capturas/` (17 en adelante).

## Lo que queda a criterio de quien construye

- Transacción con `BEGIN`/`COMMIT` en un cliente del pool o una sola sentencia con CTE (equipos usa CTE). Cualquiera vale si cumple "todo o nada".
- Nombres de archivos y componentes del cliente; si la confirmación es componente propio o parte del detalle.
- Cómo se ven exactamente las fichas de equipo y el comprobante, dentro del estilo del boceto.
- Versión exacta de `react-router` (la 7 actual).
