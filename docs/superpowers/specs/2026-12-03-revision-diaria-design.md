# Revisión diaria mínima y pantalla de avisos (Issue #14)

## Para qué
Hoy nadie se entera de que un préstamo se pasó de fecha ni de que a un equipo le toca mantenimiento:
hay que revisar la lista a mano, que es justo lo que hacía el Excel. Este Issue pone una tarea que
**cada día mira por sí sola** y deja los resultados **a la vista** del encargado y del administrador
(una sección «Avisos» con un contador), para que lo vencido no pase desapercibido.
Mateo pidió que los avisos se vean (no solo que se creen) y eligió la sección en la barra lateral.
El resto son decisiones mías que se pueden cambiar.

## Metas
- Una tarea diaria dentro del servidor que detecta **préstamos vencidos** y **mantenimientos
  pendientes** y crea **un solo aviso** por cada uno (clave única: repetir la revisión no duplica).
- Cada corrida deja una fila en `ejecucion_revision` (cuándo, qué encontró, cuántos avisos creó, si
  falló y por qué). El esquema lo exige: todo aviso apunta a la corrida que lo creó.
- Una sección **Avisos** en la barra lateral (encargado y administrador) con un **contador** de los
  avisos abiertos, visible desde cualquier pantalla, y la lista con enlace a lo que hay que atender.
- Que se pueda ejecutar la revisión **a mano** (administrador): para el ensayo del Demo Day, para
  las pruebas e2e y para no esperar al día siguiente.
- La prueba que pide el Issue: repetir la revisión sin avisos duplicados.

## No metas
- Resolver los avisos (`resuelto_en`) al devolver o al mantener, y el **reintento** de una corrida
  fallida: son del #15 (semana 8).
- Cambiar la hora o la zona de la revisión: la tabla `configuracion` existe con sus valores por
  defecto (06:00, `America/Guatemala`), pero no hay pantalla para editarla.
- Avisos por correo o WhatsApp (descartados en el README), marcar un aviso como leído, tiempo real.
- Datos de demostración (#17) y cambios al esquema: las tablas ya existen, no hace falta migrar.

## Enfoques considerados
**Cómo se muestran** (Mateo eligió la A):
1. **Sección «Avisos» en la barra lateral con contador** (elegido).
2. Franja arriba de Préstamos e Inventario: solo se ve en dos pantallas y no tiene dónde mostrar la
   última revisión. Descartado.
3. Campana con lista en una cabecera: la barra lateral no tiene cabecera, habría que inventarla.
   Descartado.

**Cómo se programa:**
1. **Un reloj que despierta cada minuto dentro del servidor** (elegido). Cada minuto pregunta:
   «¿ya es la hora y hoy aún no hubo corrida?». Si sí, revisa. Ese mismo chequeo hace de
   **recuperación**: si el servidor estuvo apagado a las 06:00 y arranca a las 09:00, revisa al
   arrancar. No hay que calcular «la próxima vez» (se descuadraría si el equipo se suspende).
2. Un temporizador que se dispara a la hora exacta. Descartado: hay que recalcular la próxima hora y
   no se recupera solo de un servidor apagado.
3. Una tarea del sistema operativo o `pg_cron`. Descartado: pide infraestructura que el proyecto no
   tiene; el README ya dice que el servidor debe estar activo.

## Servidor
### La revisión (`revisar`)
- **«Hoy» es la fecha en la zona de `configuracion`** (`America/Guatemala`), calculada en SQL con
  `now() at time zone`. Aquí no hay navegador que mande su fecha, y esa tabla existe justo para esto.
- **Vencido**: préstamo sin devolución y `fecha_prevista` anterior a hoy. Aviso `prestamo_vencido`
  con `fecha_referencia = fecha_prevista`.
- **Pendiente**: equipo `disponible` o `prestado` con `proximo_mantenimiento` de hoy o anterior.
  (Uno `en_mantenimiento` ya está en servicio y uno `de_baja` no cuenta.) Aviso
  `mantenimiento_pendiente` con `fecha_referencia = proximo_mantenimiento`. Mi decisión: contar
  también el prestado, porque el encargado quiere saber que ese equipo ya toca.
- **Pasos**: (1) insertar la corrida `en_curso`; (2) `insert … on conflict do nothing` de todos los
  avisos de una vez, contando los que de verdad se crearon; (3) cerrar la corrida `correcta` con
  los tres conteos. Si algo falla, la corrida queda `fallida` con el mensaje y **no se reintenta
  hasta mañana** (el reintento es del #15); mañana vuelve a buscar todo lo vencido.
- Un aviso se crea una vez por préstamo y fecha: si el préstamo sigue vencido mañana, no se crea
  otro. Si se corrige su fecha prevista, el aviso viejo deja de aplicar y, si vuelve a vencer, sale
  uno nuevo (otra `fecha_referencia`).
- **Dos corridas a la vez** (el reloj y el botón): los índices únicos impiden duplicados; cada
  corrida cuenta solo los avisos que ella creó.

### El reloj
- `iniciarReloj` arranca desde `index.ts` (no desde `crearApp`, para que las pruebas no lo disparen).
  Cada 60 s ejecuta `tocaRevisar`: ¿la hora local ya pasó `hora_revision`, y no hay ninguna corrida
  (de cualquier estado) iniciada hoy? Si sí, llama a `revisar`. Recibe «ahora» por parámetro para
  poder probarlo sin esperar.
- Se puede apagar con `REVISION_AUTOMATICA=no` (la usa la suite e2e, para que nada cree avisos por
  su cuenta mientras las pruebas los provocan a mano). Encendida por defecto.
- Un error del reloj se escribe en el registro del servidor y no lo tumba.

### Rutas (`/api/avisos`)
- `GET /api/avisos` — encargado y administrador (usuario 403, sin sesión 401). Respuesta:
  `{ avisos, total, ultimaRevision }`. `ultimaRevision` es la corrida más reciente
  (`{ iniciadoEn, estado, avisosCreados }`) o `null`.
- **La lista solo trae avisos cuyo problema sigue siendo real**, calculado en la consulta: el
  préstamo sigue abierto y con la misma fecha prevista, o el equipo sigue pendiente y con el mismo
  `proximo_mantenimiento`. Así un aviso de un préstamo ya devuelto no se ve, aunque su
  `resuelto_en` siga vacío hasta que el #15 lo marque.
- Cada aviso trae lo necesario para pintarlo sin pedir más: tipo, fecha de referencia, días de
  retraso (hoy menos `fecha_referencia`), y el préstamo (id, equipo, persona) o el equipo
  (id, tipo, número). Orden: el más atrasado primero. Sin paginación (son pocos y el total viaja).
- `POST /api/avisos/revision` — solo administrador (encargado 403). Ejecuta `revisar` y responde
  `{ ejecucion: { prestamosVencidos, mantenimientosPendientes, avisosCreados } }`. Repetirlo da
  `avisosCreados: 0`.

## Cliente
- `navegacion.ts`: la sección `/avisos` («Avisos», con un ícono de alerta) para encargado y
  administrador, antes de Auditoría en el administrador y al final en el encargado.
- **Contador en la barra lateral**: un número naranja junto a «Avisos» (nada si es 0). Se pide al
  entrar y se vuelve a pedir al cambiar de pantalla y cada 5 minutos; la pantalla de Avisos usa los
  mismos datos para que el número y la lista no se contradigan. El lector de pantalla lo anuncia
  («Avisos, 3 abiertos»).
- **Pantalla Avisos**: título, línea de «Última revisión: hoy 06:00 · correcta» (hora de Guatemala;
  «Aún no se ha revisado» si no hay corrida) y una fila por aviso: píldora del tipo con su símbolo
  (▲ como las demás, no solo color), equipo y persona, «7 días tarde» o «venció el 28 nov», y un
  enlace al préstamo (`/prestamos/:id`) o a la sección donde se atiende el mantenimiento
  (Inventario para el encargado, Equipos para el administrador). Vacío: «No hay avisos abiertos.»
- El administrador ve además **«Revisar ahora»**: ejecuta la revisión y avisa «Revisión hecha: N
  avisos nuevos». Mientras corre queda desactivado; un error se muestra con el mismo componente de
  error de las otras pantallas.

## Pruebas
- **Servidor** (base real): la revisión crea los avisos de un préstamo vencido y de un
  mantenimiento pendiente; **repetirla no duplica** (la del Issue); no avisa de un préstamo
  devuelto, uno que vence hoy o mañana, un equipo en mantenimiento o de baja, ni un próximo
  mantenimiento futuro; el prestado con mantenimiento vencido sí; la corrida deja sus conteos y su
  estado; una base que falla deja la corrida `fallida` con el error; dos revisiones a la vez no
  duplican. `tocaRevisar` con «ahora» inyectado: antes de la hora no; después sin corrida hoy, sí;
  con una corrida de hoy (incluso fallida), no; al día siguiente, sí. `GET /api/avisos`: 401/403/200
  por rol, orden, días de retraso, y que un préstamo devuelto o un mantenimiento ya hecho
  desaparece. `POST /api/avisos/revision`: 403 al encargado, 200 al administrador.
- **Cliente**: la función que redacta «N días tarde» / «venció el …» (lógica pura, como el resto).
- **e2e**: el administrador crea (por la API) un préstamo ya vencido y un equipo con mantenimiento
  pendiente, pulsa «Revisar ahora» y ve las dos filas y el contador; pulsarlo otra vez no suma
  nada; el encargado ve los mismos avisos y no tiene el botón; al devolver el préstamo, su aviso
  desaparece. Cuenta como la del Issue, pero de punta a punta. No hace falta tocar la base: la API
  acepta un próximo mantenimiento pasado y un préstamo con salida de hasta 7 días atrás (salida
  hace 5 días y fecha prevista ayer ya es un vencido).

## Decisiones mías que puedes cambiar
- «Hoy» en la zona de `configuracion` (no UTC como en las pantallas de préstamos).
- El equipo **prestado** con mantenimiento vencido también avisa.
- La lista filtra por «sigue siendo real» en vez de esperar al #15.
- El botón «Revisar ahora» (no lo pide el Issue; sin él no se puede ensayar ni probar de punta a
  punta sin esperar un día).
- Una corrida fallida no se reintenta hasta mañana.
- El contador se refresca al navegar y cada 5 minutos, sin tiempo real.

## Lo que queda al constructor
Nombre y dibujo del ícono de alerta, los textos exactos de los mensajes, dónde vive el estado
compartido del contador en React, y cómo se prueba el reloj (basta con `tocaRevisar` y `revisar`;
el `setInterval` en sí no necesita prueba).
