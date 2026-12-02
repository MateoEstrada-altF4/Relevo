# Devoluciones y listas de activos, devueltos y vencidos (Issue #11)

## Para qué
Hoy un préstamo se abre, se corrige y se elimina por error, pero **nunca se cierra**: el equipo no
puede volver a `disponible` por el camino normal. Este Issue cierra el ciclo (prestar → devolver) y
deja ver el estado de los préstamos: qué sigue fuera, qué ya volvió y qué se pasó de fecha.
Mateo pidió avanzar con las propuestas de abajo (no hubo ronda de preguntas): son decisiones mías
que se pueden cambiar.

## Metas
- Registrar la devolución de un préstamo abierto: el equipo vuelve a `disponible`.
- Filtrar la lista por estado: **Activos**, **Vencidos**, **Devueltos** (y **Todos**).
- Paginar `GET /api/prestamos` (pendiente desde el #9: hoy devuelve todo el historial y el cliente
  filtra en el navegador).
- Prueba del recorrido completo: prestar, devolver, ver el préstamo en «Devueltos» y volver a prestar.
- Cerrar la idea de Jorge del #10: extraer `useMarcaDeNavegacion<T>` ahora que hay una tercera marca.

## No metas
- Avisos de vencidos y su resolución al devolver (semanas 7 y 8).
- Mantenimiento por equipo (otro Issue de la semana 6).
- Deshacer una devolución (si se registró mal, hoy no hay camino; se anota como pendiente).
- Auditoría de la devolución: la columna `devolucion_registrada_por` ya guarda usuario y fecha, y el
  plan solo pide auditar bajas y eliminaciones.

## Enfoques considerados
1. **`PATCH /api/prestamos/:id` con `fechaDevolucion`** (reutilizar la corrección). Descartado:
   `PATCH` corrige fecha prevista y nota con su propia auditoría y mensajes; mezclar la devolución
   ahí confunde dos acciones con reglas distintas (una exige motivo en la auditoría, la otra libera
   el equipo).
2. **`POST /api/prestamos/:id/devolucion`** (elegido). Una acción con nombre propio, un cuerpo
   propio y una sola sentencia SQL.
3. **Filtrar y paginar en el cliente** (como hoy). Descartado: ya se anotó que no escala y el
   historial solo crece.

## Servidor
### Registrar la devolución
- `POST /api/prestamos/:id/devolucion` con `{ fechaDevolucion, observaciones? }`. Roles: encargado y
  administrador, como el resto de préstamos.
- `fechaDevolucion`: «AAAA-MM-DD» real. No puede ser futura (un día de margen sobre el «hoy» UTC,
  por la zona de quien registra, igual que la fecha de salida) ni anterior a la salida. El mensaje
  de la fecha anterior a la salida lo da la validación y la base lo respalda (`prestamo_devolucion_ck`).
- `observaciones`: texto opcional, recortado, máx. 500 («Cómo volvió el equipo»); vacío = `null`.
- **Una sola sentencia** (todo o nada): actualiza el préstamo solo si `fecha_devolucion is null`
  (pone fecha, `devolucion_registrada_por`, observaciones y `actualizado_en`) y deja el equipo en
  `disponible` solo si estaba `prestado`. Dos devoluciones a la vez: una gana (200) y la otra
  recibe 409.
- Respuestas: 200 `{ prestamo }` · 400 cuerpo inválido, fecha futura o anterior a la salida ·
  404 no existe · 409 ya se devolvió.
- `Prestamo` gana `observacionesDevolucion` y `devolucionRegistradaPor` (nombre de la cuenta),
  `null` mientras esté abierto.

### Lista filtrada y paginada
- `GET /api/prestamos?estado=todos|activos|vencidos|devueltos&q=…&pagina=1&hoy=AAAA-MM-DD`.
- **«Vencido» depende de «hoy»**, y el «hoy» del servidor (UTC) puede ser otro día que el de quien
  mira. Como en el resto del proyecto, el cliente manda **su** fecha local en `hoy`; el servidor la
  acepta solo dentro de un día de margen sobre su «hoy» UTC (si no, 400). Sin `hoy`, usa el UTC.
- Definiciones (de `Relevo-db/especificaciones.md`): **Vencido** = sin devolución y prevista
  *anterior* a hoy · **Activo** = sin devolución y prevista hoy o después (incluye «vence hoy»; el
  texto «Vence hoy» sigue saliendo en la píldora) · **Devuelto** = con fecha de devolución.
- Orden: el de hoy (abiertos por fecha prevista, luego devueltos del más reciente al más antiguo).
- Páginas de 20. Respuesta: `{ prestamos, total, pagina, paginas, conteos: { activos, vencidos,
  devueltos } }`. Los conteos son del historial completo, sin la búsqueda, para rotular los filtros.
- **La búsqueda pasa al servidor** (con paginación, filtrar en el cliente solo vería una página).
  Busca en «tipo número» y en la persona, sin distinguir mayúsculas ni acentos: el esquema no tiene
  la extensión `unaccent`, así que se pliega con `translate(lower(…))` en SQL y el mismo pliegue en
  el cliente. Mi decisión: no agregar una extensión por esto.
- `pagina` fuera de rango → se devuelve la última (no un error): evita una pantalla vacía cuando
  el filtro encoge la lista.

## Cliente
- **Detalle:** botón «Registrar devolución» (solo si está abierto) junto a «Corregir» y «Eliminar
  por error»; abre una ventana (`DialogoDevolver`, sobre `Modal`) con la fecha (hoy por defecto,
  entre la salida y hoy) y observaciones opcionales. Al salir bien, vuelve a la lista con un aviso
  «Préstamo PR-0012 devuelto. Equipo 03 quedó disponible.».
  Un 409 («ya se devolvió») cierra la ventana, recarga el detalle y deja el aviso en la página
  (mismo reparto que en eliminar); un 404 vuelve a la lista.
- El detalle de un préstamo devuelto muestra la devolución real, quién la registró y las
  observaciones.
- **Lista:** cuatro filtros (`Todos · Activos 5 · Vencidos 2 · Devueltos 18`) en la URL
  (`?estado=vencidos&pagina=2&q=ana`), para que recargar o volver atrás conserve la vista;
  paginación «Anterior / Siguiente (página 2 de 5)». El buscador espera una pausa corta antes de
  pedir (no una petición por tecla).
- **`useMarcaDeNavegacion<T>(clave)`** (nuevo): lee un valor de `location.state`, lo copia a estado
  local, lo borra del historial y devuelve `[valor, descartar]`. Lo usan los tres avisos:
  `registrado` (detalle), `eliminado` y `devuelto` (lista).

## Pruebas (base real, `PGPORT=5434`)
- Devolver: permisos (401/403), equipo vuelve a `disponible`, se puede volver a prestar, fecha
  futura / anterior a la salida / inválida → 400, ya devuelto → 409 sin cambios, inexistente → 404,
  dos devoluciones simultáneas → un 200 y un 409.
- Lista: cada filtro con préstamos de los tres estados, el borde «vence hoy» (activo) frente a
  «ayer» (vencido), `hoy` con un día de margen y fuera de margen → 400, paginación (tamaño, página
  fuera de rango, `total` y `paginas`), búsqueda con acentos, conteos.
- **Recorrido completo** en una sola prueba: registrar → verlo en «Activos» → devolver → verlo en
  «Devueltos» y no en «Activos» → el equipo sale como `disponible` → registrar otro préstamo.
- Cliente: pruebas de las funciones puras (pliegue de acentos, armado y lectura de la URL de la
  lista). Las ventanas y la lista se verifican en el navegador (el proyecto no tiene pruebas de
  componentes React).

## Documentación
Sección nueva del manual («Devolver un equipo y consultar préstamos») con captura.

## Para el constructor
Textos, colores y posición de botones: seguir el boceto de devolución y los componentes existentes
(`Modal`, `Boton`, `AreaTexto`, `Alerta`, `PildoraPrestamo`).
