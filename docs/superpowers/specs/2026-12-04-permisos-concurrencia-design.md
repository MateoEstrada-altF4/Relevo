# Pruebas de permisos y concurrencia (Issue #16)

## Para qué
El Issue pide un «recorrido completo de crear, consultar, corregir, eliminar con motivo y devolver»
con pruebas de permisos y concurrencia. Es el entregable «Recorrido completo y permisos» de la
semana 8, antes del Demo Day. Cada operación ya tiene sus pruebas sueltas (401/403/200 y «a la
vez»); falta comprobar que **todo junto** funciona y que **ninguna ruta se quedó sin candado**.
Además se atienden las 3 ideas que Jorge dejó en el PR del #15.

## Metas
1. **Las 3 ideas de Jorge**, cada una con su prueba:
   - `revisar` deja la corrida en `correcta` aunque `cerrarCorridasAtascadas` ya la hubiera
     marcado `fallida` (hoy el `update` viola `ejecucion_error_ck`). Se comenta que los 10 minutos
     son una estimación.
   - `tocaRevisar` pide `now()` a la base en la misma consulta que lee la configuración: un solo
     reloj para decidir, revisar y cerrar corridas atascadas.
   - La franja amarilla del encargado deja de usar `role="status"` (decisión mía: párrafo normal,
     porque es texto de la página y no una actualización en vivo).
2. **Matriz de permisos** en el servidor: cada ruta de `/api` contra cada rol (sin sesión, usuario,
   encargado, administrador) y contra «administrador con contraseña temporal». Una prueba falla si
   se añade una ruta que no está en la tabla: así no se cuela una sin candado.
3. **Concurrencia entre operaciones distintas** (las de la misma operación ya existen): devolver
   mientras se corrige, corregir mientras se elimina, revisar mientras se devuelve, registrar
   mantenimiento mientras se da de baja. Cada una termina en un estado coherente.
4. **Recorrido e2e en el navegador** (`e2e/pruebas/recorrido.spec.ts`), con las pantallas reales:
   - el administrador **crea** un equipo con «Nuevo equipo»;
   - el encargado registra un préstamo, lo **consulta** en el detalle, **corrige** la fecha o la
     nota, **elimina por error con motivo**, registra otro préstamo y lo **devuelve**;
   - el administrador ve en Auditoría cada paso (corrección y eliminación con su motivo);
   - el usuario sin permiso no ve Préstamos ni Equipos.

## No metas
- Datos de demostración y ensayo del Demo Day (#17).
- Cambiar rutas o reglas de permisos: si la matriz encuentra un hueco real, se corrige y se cuenta
  aparte; no se rediseña nada.
- Las 4 ideas menores del #15 que no son de Jorge (espera de 30 s, punto doble, etc.).

## Enfoques considerados
- **Solo servidor** (matriz y concurrencia), sin e2e. Más rápido, pero el Issue habla de
  «recorrido» y el e2e es lo que atrapa botones que no existen. Descartado por Mateo.
- **Solo e2e.** Lento y no puede provocar carreras exactas. Descartado.
- **Servidor + un recorrido e2e** (elegido por Mateo): la matriz y las carreras en el servidor,
  donde son rápidas y exactas, y un único recorrido de navegador para lo visible.

## Decisiones mías (se pueden cambiar)
- Un solo recorrido e2e largo (como `prestamos.spec.ts`), con equipos creados por la prueba.
- `role="alert"` no: el aviso amarillo no es urgente; párrafo normal.
- Las pruebas del servidor usan `ayudasRevision.ts` y borran lo que crean (comportamiento del #15).

## Orden de trabajo
Ideas 1–3 de Jorge → matriz de permisos → concurrencia → recorrido e2e → `verificar` y `e2e` locales.
Un commit por parte, en `feature/permisos-concurrencia`; sin push ni PR hasta que lo pidas.
