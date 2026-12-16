# Pantallas pendientes: diseño de los tres PR

Fecha: 2026-12-15. Issues: #43 (PR A), #44 (PR B1), #45 (PR B2). Todo debe estar terminado el 15 de diciembre, porque el Demo Day es el 16.

## Intención

Faltan 15 pantallas del boceto (`docs/pantallas-pendientes.pptx`). El administrador no puede crear ni gestionar cuentas, ver ni programar la revisión diaria, ni abrir la ficha de un equipo. El rol Usuario no tiene ninguna pantalla (`SECCIONES.usuario` está vacío) y no puede pedir equipos. En el demo deben verse los tres roles funcionando.

## Metas, no metas y antimetas

- **Metas:** las 15 pantallas del boceto funcionando contra el servidor real, con permisos decididos en el servidor y pruebas en cada ruta nueva.
- **No metas:** notificaciones por correo, apartar un equipo antes de aprobar (una solicitud en revisión no aparta nada), cambiar el esquema de la base.
- **Antimetas:** que una pantalla se vea bien pero el servidor deje pasar al rol equivocado; que una solicitud aprobada deje datos inconsistentes.

## Restricciones

- Sin cambios en `Relevo-db/sql/01-esquema.sql`: las tablas `solicitud`, `ejecucion_revision`, `configuracion` y `persona.usuario_id` ya existen.
- Mismas convenciones de siempre: TypeScript, Prettier, ESLint y `tsc` limpios; textos en español; commits en inglés sin firma de coautoría; acciones sensibles a `auditoria`; fechas en UTC.
- Cada PR sale de su Issue y su rama; nada se commitea en `main`.

## Enfoques considerados

1. Cadena A → B1 → B2.
2. **A y B1 en paralelo desde `main`, B2 sobre B1 (elegido).** A y B1 tocan módulos distintos. B2 es el único apilado: antes de mergear B1 se cambia la base de B2 a `main`, sin borrar la rama de B1 y con CI verde.
3. Un solo PR de backend y luego dos de pantallas: el primero queda enorme y mezcla cosas sin relación.

## PR A (#43): administrador

Rama `feature/pantallas-admin`.

Servidor:
- `GET /api/usuarios` (lista con rol, estado y si debe cambiar contraseña) y `PATCH /api/usuarios/:id` (cambiar rol, activar o desactivar). Solo administrador. Un administrador no puede quitarse su propio rol ni desactivarse a sí mismo, y no se puede dejar el sistema sin ningún administrador activo. Cada cambio va a `auditoria`.
- `GET` y `PUT /api/configuracion/revision` (hora y zona horaria, validadas) y `GET /api/revision/ejecuciones` (paginado). Solo administrador. El PUT va a `auditoria`.
- `GET /api/equipos/:id/prestamos` (quién lo ha tenido), para administrador y encargado.

Cliente: Nueva cuenta, Cuentas, Revisión diaria y Ficha del equipo (esta última la usa también el encargado), con sus rutas y entradas en la barra del administrador.

## PR B1 (#44): backend de solicitudes

Rama `feature/solicitudes-backend`.

- `POST /api/solicitudes` (usuario): crea una solicitud de tipo `equipo` o `mas_tiempo`. La persona sale de `persona.usuario_id` de la cuenta, nunca del cuerpo de la petición. Un `mas_tiempo` solo puede pedirse sobre un préstamo propio y abierto, y la fecha nueva debe ser posterior al vencimiento actual. Un `equipo` solo puede pedirse si el equipo está disponible. Los duplicados en revisión ya los impiden los índices únicos; la ruta los responde como 409.
- `GET /api/solicitudes`: el usuario ve solo las suyas; el encargado y el administrador ven todas, con filtro por estado.
- `POST /api/solicitudes/:id/aprobar` y `/rechazar` (encargado y administrador): una sola sentencia con `where estado = 'en_revision'`, para que dos respuestas a la vez no se pisen; la segunda recibe 409. Rechazar exige `respuesta`. Cada respuesta va a `auditoria`.
- **Qué hace aprobar (decidido por Mateo para `equipo`; el resto es decisión mía):** aprobar cambia la solicitud y actúa sobre el préstamo **en una sola sentencia**, todo o nada, con el mismo método que `registrarPrestamo` y `corregirPrestamo`.
  - `equipo`: crea el préstamo de esa persona. Sale el mayor entre `fecha_desde` y hoy, vence en `fecha_hasta`, la nota lleva el motivo, `registrado_por` es quien aprueba, y el equipo pasa a «prestado». Si el equipo ya no está disponible, o `fecha_hasta` ya pasó, no se aprueba: responde 409 con el motivo y la solicitud sigue en revisión, para que el encargado la rechace con una explicación. El encargado ve ese error en pantalla.
  - `mas_tiempo`: mueve `fecha_prevista` del préstamo a `fecha_hasta`, con la fila `corregir_fecha` en `auditoria`. Si el préstamo ya se devolvió, 409.
  - Aprobar y rechazar quedan además en `auditoria` (`aprobar_solicitud`, `rechazar_solicitud`).
- Rutas de lectura para el usuario: `GET /api/mis-prestamos` (los suyos, abiertos y devueltos), `GET /api/mis-avisos` (avisos de sus préstamos vencidos) y `GET /api/equipos/disponibles` (solo lectura, sin datos internos).
- Pruebas: matriz de permisos por rol, que un usuario no vea cosas de otro, carreras de aprobar y rechazar a la vez, dos solicitudes del mismo equipo aprobadas a la vez (solo una crea el préstamo), aprobar contra un registro manual simultáneo, y un recorrido completo.

## PR B2 (#45): pantallas del usuario y bandeja del encargado

Rama `feature/pantallas-usuario`, apilada sobre B1.

- Base del rol Usuario: sus secciones en `SECCIONES.usuario`, su inicio, su color de acento y su barra.
- Las 10 pantallas: Mis equipos, Mis equipos con préstamo vencido, Equipos disponibles, Solicitar equipo, Solicitud enviada, Mis solicitudes, Mis préstamos, Mi préstamo, Pedir más tiempo y Mis avisos.
- Atender solicitudes, para el encargado: lista por estado, aprobar y rechazar con motivo, con aviso si otra persona ya la respondió.
- Entradas en la barra del encargado (con contador de solicitudes en revisión) y rutas protegidas por rol.

## Decisiones tras la revisión del diseño

Un subagente revisó este documento contra el código. Lo que decidí yo (marcado como mi decisión) y lo que quedó pendiente de Mateo:

- **Pendiente de Mateo, auditoría:** la restricción de `auditoria.accion` solo admite cinco acciones (`01-esquema.sql:331`, `ACCIONES_AUDITORIA` en `servidor/src/auditoria/modelo.ts`). Hay que ampliarla con `aprobar_solicitud`, `rechazar_solicitud`, `cambiar_rol`, `cambiar_estado_cuenta` y `cambiar_revision`. Esto contradice «no tocar el esquema».
- **Pendiente de Mateo, personas de las cuentas Usuario:** hoy ningún código crea la fila de `persona` ligada a una cuenta.
- **Mi decisión, aprobar una solicitud de equipo:** si `fecha_hasta <= max(fecha_desde, hoy)` o el equipo tiene una devolución posterior a la salida, no se aprueba (409 con el motivo, no 500), porque `prestamo_fechas_ck` exige que la fecha prevista sea posterior a la salida. Si `fecha_desde` es futura, el equipo queda «prestado» desde la aprobación; una solicitud en revisión no aparta nada.
- **Mi decisión, cuentas:** «no dejar el sistema sin administrador activo» se comprueba en la misma sentencia del `PATCH`, para que dos cambios simultáneos no puedan dejarlo sin administrador. Desactivar una cuenta con préstamos abiertos o solicitudes en revisión se permite, sin tratamiento especial.
- **Mi decisión, detalles:** `GET /api/equipos/disponibles` se registra antes de `GET /:id` y fuera del `exigirRol` de encargado y administrador. `app.ts` monta `/api/revision`. La hora y la zona se validan con `Intl` y el formato `HH:MM`.

## Lo que queda al implementador

Nombres exactos de rutas y archivos dentro de estas pautas, el diseño visual de cada pantalla según el boceto, mensajes de error y la organización de las pruebas, siguiendo los módulos que ya existen.

## Riesgos

- Mergear depende de la revisión de Jorge, no de mí; para el demo bastan las ramas.
- El #17 (datos de demostración) necesita solicitudes y cuentas de ejemplo; se siembran al terminar B1.
