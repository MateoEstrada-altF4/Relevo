# Eliminar un préstamo con motivo (Issue #10)

## Para qué
A veces un préstamo se registra por error (equipo o persona equivocados). Como no se puede cambiar el equipo ni la persona (Issue #8), la salida es eliminarlo y registrarlo de nuevo. Debe quedar rastro: quién, por qué y qué se borró.

## Metas
- Eliminar un préstamo **sin devolución**, con **motivo obligatorio**.
- El equipo vuelve a quedar `disponible`.
- La auditoría guarda `eliminar_prestamo` con usuario, motivo y datos mínimos.
- Cerrar las dos ideas de Jorge del Issue #9.

## No metas
- Eliminar préstamos con devolución (Issue #11 los maneja; aquí responden 409).
- Borrado suave con columnas nuevas: el esquema ya fija "se borra y se deja rastro".
- Pantalla de auditoría (viene después).

## Enfoque
Una sola forma razonable: `DELETE` real más una fila en `auditoria`, en **una sola sentencia SQL** (un `DELETE ... RETURNING` dentro de un `WITH` que alimenta el `INSERT`), igual que `eliminarEquipo`. Una columna de borrado suave obligaría a cambiar el esquema y a filtrar en cada consulta; se descartó.

## Servidor
- `DELETE /api/prestamos/:id` con `{ motivo }`. Roles: encargado y administrador (como el resto de préstamos; el boceto lo muestra al encargado).
- Una sentencia: borra el préstamo solo si `fecha_devolucion is null`; en la misma sentencia pone el equipo en `disponible` y escribe la auditoría.
- Datos de la auditoría: `equipo_id`, `persona` (el nombre; sin `persona_id`, porque la persona puede borrarse justo después y el id quedaría colgando), `fecha_salida`, `fecha_prevista`, `registrado_por` (el nombre) y `registrado_por_id` (un nombre puede cambiar; el id identifica a la cuenta).
- **Mi decisión (Mateo puede cambiarla):** si la persona no tiene más préstamos ni cuenta, también se borra, para que un nombre mal escrito no siga en las sugerencias de "Recibe". Va aparte del borrado del préstamo y solo si no queda ninguno que la use, para no chocar con un registro simultáneo.
- Respuestas: 200 · 400 motivo vacío o solo espacios (máx. 500) · 404 no existe · 409 ya se devolvió. Los avisos del préstamo se borran solos (`ON DELETE CASCADE`).
- Concurrencia: dos eliminaciones a la vez dejan una sola fila de auditoría (la segunda recibe 404).

## Cliente
- Botón "Eliminar por error" en el detalle, solo si el préstamo está abierto.
- Ventana del boceto: texto explicativo, motivo obligatorio, "Conservar préstamo" / "Eliminar préstamo", sobre el `Modal` existente.
- Al eliminar: volver a la lista con un mensaje de confirmación.

## Primero: ideas de Jorge (Issue #9)
1. `RegistrarPrestamo.tsx`: recargar la lista solo cuando el 409 trae `conflicto`; los demás errores se muestran de inmediato sin tocar la lista (matiz: el 400 "El equipo no existe" también deja la lista vieja, así que se recarga también).
2. Color `rl-aviso` en `App.css` para `#ff8257` y usar `bg-rl-aviso` en `Modal.tsx`, `PildoraPrestamo.tsx` y `DetallePrestamo.tsx`.

## Pruebas (base real, `PGPORT=5434`)
Permisos por rol (401/403); eliminar deja el equipo disponible y una fila de auditoría con motivo y datos; motivo vacío → 400; devuelto → 409 sin cambios; inexistente → 404; persona sin más usos se borra y con otro préstamo se conserva; dos eliminaciones a la vez → una sola fila. La ventana se verifica en el navegador (el proyecto no tiene pruebas de componentes).

## Para el constructor
Nombre exacto de textos, colores y posición del botón: seguir el boceto "Eliminar préstamo con motivo" y los componentes existentes.
