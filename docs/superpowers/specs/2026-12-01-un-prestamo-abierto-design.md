# Diseño: un equipo, un préstamo abierto — Issue #9

## Por qué

Relevo existe para saber quién tiene cada equipo. Si un equipo pudiera tener dos préstamos abiertos, habría dos responsables y la aplicación dejaría de servir para lo único que importa. La planificación marca esta regla y su prueba como lo que **no se recorta nunca**.

## Lo que ya existe (Issue #8)

- El índice único parcial `prestamo_abierto_uk` (`prestamo (equipo_id) where fecha_devolucion is null`) está en `Relevo-db/sql/01-esquema.sql`.
- `registrarPrestamo` (`servidor/src/prestamos/datos.ts`) es una sola sentencia: pasa el equipo a `prestado`, crea la persona y el préstamo. PostgreSQL la ejecuta de forma atómica, así que equivale a la transacción que pide el Issue. Si dos registros chocan, el `update` del equipo solo deja pasar a uno y el índice es la última barrera (23505 → 409).
- El formulario muestra el 409 como una línea roja y recarga la lista de disponibles.

## Objetivos

- **Prueba automática de duplicados concurrentes:** 5 registros a la vez del mismo equipo dan exactamente un 201 y cuatro 409; queda un solo préstamo abierto, el equipo en `prestado` y ninguna persona de más.
- **El 409 dice quién se adelantó:** si el equipo ya tiene un préstamo abierto, la respuesta lleva `conflicto: { prestamoId, persona, registradoPor, creadoEn }` además del `error`. Los cuatro 409 de la prueba apuntan al préstamo ganador.
- **Ventana "alguien se te adelantó"** (boceto 08), en lugar de la línea roja, cuando el 409 trae `conflicto`:
  - Título: "Laptop 09 acaba de salir" (nombre del equipo elegido).
  - Texto: "{registradoPor} la registró hace {tiempo} para {persona}. Tu préstamo no se guardó, así que el equipo sigue con un solo responsable."
  - Recuadro "Registró primero: {persona}" frente a "Tu intento: {lo que escribiste}" tachado.
  - Aviso: "La lista de equipos disponibles ya está actualizada."
  - Botones: **Ver préstamo actual** (abre `/prestamos/{prestamoId}`) y **Elegir otro equipo** (cierra la ventana; el nombre, las fechas y la nota se quedan escritos y ningún equipo queda elegido).
- Debajo de la vista previa, el aviso del boceto: "El equipo se reserva cuando confirmas. Si alguien se te adelanta, te lo diremos sin guardar nada."

## No objetivos

- Reservar el equipo al elegirlo (antes de confirmar): el boceto dice explícitamente que se reserva al confirmar.
- Cambiar el esquema.
- Devoluciones, eliminar préstamos (#10, #11).

## Anti-objetivos

- Que la ventana aparezca cuando el equipo no está libre por otro motivo (mantenimiento, de baja, devuelto después de la salida): esos casos siguen con su mensaje de siempre, porque no hay un préstamo que mostrar.
- Que "Elegir otro equipo" borre lo que la persona ya escribió.
- Que la prueba de concurrencia pase por casualidad: las 5 peticiones salen a la vez con `Promise.all` y se comprueba el estado final en la base, no solo los códigos.

## Enfoques considerados

1. **Devolver el conflicto en el mismo 409 (elegido).** El servidor ya diagnostica por qué falló el registro (`diagnosticar`); basta con leer también el préstamo abierto del equipo. Una sola petición, y el cliente tiene todo para la ventana.
2. Que el cliente pida `GET /api/prestamos` tras el 409 y busque el préstamo del equipo. Dos peticiones y lógica duplicada en el cliente; además, entre ambas el préstamo podría cambiar.
3. Reservar el equipo al elegirlo. Lo descarta el boceto y complicaría el caso de quien elige y se va.

## Decisiones (de Mateo)

- Aprobado el diseño propuesto el 2026-12-01: 409 con `conflicto`, prueba de 5 registros simultáneos, ventana del boceto 08 sobre el `Modal` existente, rama `feature/un-prestamo-abierto`.

## Decisiones mías (a revisar)

- Exponer quién registró el préstamo es seguro: solo el encargado y el administrador llegan a esta ruta, y ya ven todos los préstamos.
- El "hace {tiempo}" se calcula en el cliente con `creadoEn` y la hora local: "hace unos segundos" por debajo de un minuto, "hace N minutos" por debajo de una hora y, si no, la fecha y hora. Si el reloj del cliente va atrasado y el resultado sale negativo, cuenta como "hace unos segundos".
- El `conflicto` solo aparece cuando el equipo tiene un préstamo abierto; el mensaje (`error`) no cambia, así que cualquier cliente que solo lea `error` sigue funcionando.

## Lo que queda al implementador

- Dónde vive el texto del tiempo relativo (`formato.ts` o `prestamos.ts`) y sus pruebas.
- La forma exacta del componente de la ventana, siguiendo `Modal` y los colores del rol.
