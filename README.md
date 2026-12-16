![Estático](https://img.shields.io/badge/Proyecto--Relevo-Activo-blue)
![Issues](https://img.shields.io/github/issues/MateoEstrada-altF4/Relevo)
![Último commit](https://img.shields.io/github/last-commit/MateoEstrada-altF4/Relevo)
![Licencia](https://img.shields.io/github/license/MateoEstrada-altF4/Relevo)

![RELEVO](./assets/logo-relevo.png)


# Relevo: control de préstamos de equipo

Aplicación web interna para registrar qué equipo tiene cada persona, cuándo debe devolverlo y cuándo toca su mantenimiento. Reemplaza el Excel de laptops, monitores y cables que hoy nadie actualiza.

## Índice de documentación

| Documento | Contenido |
|-----------|-----------|
| [Planificación](docs/planificacion.md) | Plan de trabajo semana por semana |
| [Especificaciones de la base de datos](Relevo-db/especificaciones.md) | Modelo final, relaciones, reglas y estados |
| [Diccionario de datos](Relevo-db/diccionario-de-datos.md) | Tablas, columnas y restricciones |
| [Script SQL del esquema](Relevo-db/sql/01-esquema.sql) | Crea el schema `relevo` con sus tablas, índices, restricciones y comentarios en PostgreSQL |

Diagramas:

- [Conceptual](<Relevo-db/diagramas/relevo-bd-1. Conceptual.drawio.svg>)
- [Físico](<Relevo-db/diagramas/relevo-bd-2. Físico.drawio.svg>)
- [Estados del préstamo](<Relevo-db/diagramas/relevo-bd-3. Estados del préstamo.drawio.svg>)
- [Estados del equipo](<Relevo-db/diagramas/relevo-bd-4. Estados del equipo.drawio.svg>)
- [Estados de la solicitud](<Relevo-db/diagramas/relevo-bd-5. Estados de la solicitud.drawio.svg>)

## Problema

- No se sabe quién tiene cada equipo ni cuándo debe devolverlo.
- El Excel no impide anotar dos veces el mismo equipo.
- Nadie avisa cuando un préstamo vence; depende de que alguien revise registro por registro.
- No hay historial confiable de quién recibió cada equipo.

## Solución

- Disponibilidad de cada equipo siempre al día.
- Un equipo solo puede tener un préstamo abierto a la vez, garantizado por el servidor.
- Revisión diaria automática que detecta préstamos vencidos y mantenimientos pendientes, y genera avisos dentro del sistema.
- Historial de préstamos y mantenimientos por equipo.

## Usuarios y roles

| Rol | Puede |
|-----|-------|
| **Usuario** | Consultar sus equipos y préstamos; solicitar un equipo o más tiempo para un préstamo. |
| **Encargado** | Gestionar préstamos y devoluciones; atender solicitudes; consultar inventario y avisos. |
| **Administrador** | Todo lo del encargado, y además gestionar equipos y cuentas. |

El servidor decide qué puede hacer cada rol; la interfaz solo oculta opciones.

Quien recibe un equipo no necesita cuenta: solo la tiene si entra al sistema con el rol Usuario.

## Funciones del MVP

1. **Inicio de sesión:** usuario, encargado y administrador.
2. **Equipos y mantenimiento:** crear, editar y dar de baja equipos. Un equipo sin historial se elimina; con historial se da de baja para conservar sus registros. Cada equipo guarda su último y próximo mantenimiento.
3. **Préstamos:** crear, ver y editar. Solo se eliminan si fueron un error, no tienen devolución y se registra el motivo.
4. **Devoluciones:** registrar y consultar equipos activos, devueltos y vencidos.
5. **Solicitudes:** el rol Usuario pide un equipo o más tiempo; el encargado aprueba o rechaza. Una solicitud no aparta el equipo, solo el préstamo lo hace.
6. **Revisión diaria automática:** avisos de préstamos vencidos y mantenimientos pendientes.

## Reglas que el servidor no deja romper

- **Un equipo, un préstamo abierto:** un índice único parcial en PostgreSQL rechaza duplicados aunque lleguen al mismo tiempo.
- **Todo o nada:** registrar el préstamo y actualizar la disponibilidad del equipo ocurren en una sola transacción.
- **Nada se borra sin rastro:** la auditoría guarda usuario, motivo y datos mínimos de cada registro eliminado o dado de baja.
- **Fechas coherentes:** la fecha prevista de devolución debe ser posterior a la de salida.

## Revisión diaria

1. Se ejecuta sola una vez al día, a la hora y zona horaria configuradas (por defecto 06:00, `America/Guatemala`). Un reloj dentro del servidor mira cada minuto si ya toca; si el servidor estuvo apagado a esa hora, revisa en cuanto arranca.
2. Busca préstamos cuya fecha prevista ya pasó y mantenimientos pendientes (equipos disponibles o prestados con el próximo mantenimiento de hoy o anterior). «Hoy» es la fecha en la zona configurada.
3. Crea **un solo aviso** por préstamo o mantenimiento y fecha; un índice único evita duplicados aunque la revisión se repita.
4. Cada corrida queda anotada en `ejecucion_revision` (cuándo fue, qué encontró y cuántos avisos creó).
5. El aviso se resuelve al devolver el préstamo (`resuelto_en`) o al registrar un mantenimiento que mueve el calendario del equipo (`resuelto_en` y `mantenimiento_id`), en la misma operación. Si el mantenimiento no cambia el próximo (se anota tarde uno viejo, o con la misma fecha del último y sin frecuencia, o con una fecha que no alcanza a mover un próximo ya vencido), el problema sigue siendo real y no se resuelve nada. Además la lista solo muestra los avisos cuyo problema sigue siendo real (por ejemplo, un equipo dado de baja o una fecha corregida).
6. Si la ejecución falla, se registra el error y la revisión **del día siguiente** vuelve a buscar todos los vencidos (no se reintenta el mismo día). Una corrida «en curso» de más de 10 minutos (se cayó la conexión o se cerró el servidor a mitad) pasa a «fallida». Una corrida manual hecha antes de la hora configurada no cuenta como la del día: la programada corre igual.

Condición: el servidor debe estar activo para que la revisión se ejecute. `REVISION_AUTOMATICA=no` apaga el reloj (lo usan las pruebas e2e).

**Avisos en pantalla.** El encargado y el administrador ven la sección **Avisos** en la barra lateral, con un contador de los avisos abiertos que se ve desde cualquier pantalla. Cada fila lleva al préstamo o a la sección donde se atiende el mantenimiento. El administrador puede ejecutar la revisión a mano con **Revisar ahora** (`POST /api/avisos/revision`); repetirla no duplica nada. `GET /api/avisos` entrega la lista.

**Si la última revisión falló,** la pantalla de Avisos lo dice arriba de todo, porque la lista puede estar incompleta. El administrador ve el error completo y el botón para reintentar; el encargado ve un aviso en palabras simples, sin detalles técnicos (el texto del error solo viaja al administrador). La franja desaparece cuando una revisión termina bien. La hora de «Última revisión» se muestra en la zona horaria configurada.

## Alcance

**Incluido:** inventario de equipos, préstamos y devoluciones, solicitudes, mantenimiento por equipo, revisión diaria y avisos dentro del sistema, historial y tres roles.

**Descartado:** avisos por correo, avisos por WhatsApp, códigos QR.

## Modelo de datos

Son 12 tablas en PostgreSQL, dentro del schema `relevo`, con nombres en singular:

- `rol`: catálogo de roles de las cuentas.
- `tipo_equipo`: catálogo de tipos de equipo; agregar uno nuevo es insertar una fila.
- `usuario`: cuentas que entran al sistema, cada una con su rol.
- `persona`: quien recibe los equipos; puede no tener cuenta.
- `equipo`: inventario, tipo, estado (disponible, prestado, en mantenimiento o de baja), último y próximo mantenimiento.
- `prestamo`: equipo, persona que recibe, fecha de salida, fecha prevista y fecha real de devolución.
- `mantenimiento`: historial por equipo.
- `solicitud`: peticiones de equipo o de más tiempo del rol Usuario.
- `aviso`: préstamos vencidos y mantenimientos pendientes, sin duplicados.
- `ejecucion_revision`: registro de cada revisión diaria.
- `configuracion`: hora y zona horaria de la revisión diaria.
- `auditoria`: usuario, motivo y datos mínimos de cada cambio sensible.

El detalle está en las [especificaciones](Relevo-db/especificaciones.md) y el [diccionario de datos](Relevo-db/diccionario-de-datos.md); el esquema se crea con [01-esquema.sql](Relevo-db/sql/01-esquema.sql).

## Stack

| Capa | Tecnología |
|------|------------|
| Lenguaje | TypeScript (servidor y cliente) |
| Interfaz | React |
| Servidor | Node.js con Express |
| Base de datos | PostgreSQL |
| Automatización | Tarea programada en el servidor para la revisión diaria |

## Puesta en marcha

Requisitos: Node.js 22.18 o superior y Docker Desktop abierto.

1. Copia `.env.example` como `.env` en la raíz del proyecto.
2. Levanta la base de datos. La primera vez crea el schema `relevo` con `Relevo-db/sql/01-esquema.sql`:

   ```bash
   docker compose up -d
   ```

3. Instala las dependencias, una sola vez y desde la raíz:

   ```bash
   npm install
   ```

4. Crea las cuentas de desarrollo (una por rol; ver [Cuentas de desarrollo](#cuentas-de-desarrollo)):

   ```bash
   npm run bd:semilla
   ```

5. Arranca el cliente y el servidor juntos:

   ```bash
   npm run dev
   ```

6. Abre <http://localhost:5173> e inicia sesión con una de las cuentas de desarrollo. Una vez dentro, la página muestra si el servidor responde y si la base está conectada, y lo vuelve a comprobar cada 10 segundos.

| Servicio | Dirección |
|----------|-----------|
| Cliente (React) | <http://localhost:5173> |
| Servidor (Express) | <http://localhost:3000> |
| Estado del servidor y la base | <http://localhost:3000/api/salud> |
| PostgreSQL | `localhost:5433`, base `relevo`, schema `relevo` |

En desarrollo, el cliente reenvía las llamadas a `/api` hacia el servidor, así que no hace falta configurar CORS.

| Comando | Qué hace |
|---------|----------|
| `npm run dev` | Arranca cliente y servidor con recarga automática |
| `npm test` | Corre las pruebas del servidor y del cliente |
| `npm run e2e` | Corre las pruebas de extremo a extremo con un navegador real (ver [Pruebas](#pruebas)) |
| `npm run bd:pruebas` | Corre las pruebas del esquema de la base |
| `npm run bd:semilla` | Crea (o restablece) una cuenta de desarrollo por rol |
| `npm run bd:demo` | Carga datos de demostración sobre un inventario vacío (antes hace falta `bd:semilla`) |
| `npm run bd:personas` | Crea o vincula la persona de las cuentas Usuario que aún no la tienen (una sola vez) |
| `npm run build` | Genera el cliente para producción en `cliente/dist` |
| `npm run bd:levantar` | Levanta PostgreSQL |
| `npm run bd:apagar` | Apaga PostgreSQL sin borrar los datos |
| `npm run tipos` | Revisa los tipos de TypeScript en servidor y cliente |
| `npm run lint` | Revisa el código con ESLint (`lint:arreglar` corrige lo que pueda) |
| `npm run formato` | Da formato con Prettier (`formato:revisar` solo comprueba) |

Si cambias `01-esquema.sql`, borra la base con `docker compose down -v` y vuelve a levantarla para que se aplique.

Las fechas se guardan y viajan en UTC (la base y cada conexión del servidor usan `UTC`); la conversión a hora de Guatemala se hace solo al mostrarlas en el cliente. Si ya tenías la base creada, `docker compose up -d` aplica la zona UTC sin borrar datos.

Para comprobar que la base trabaja en UTC: `docker compose exec db psql -U relevo -d relevo -Atc "show timezone"` debe responder `UTC`.

El código sigue el formato de Prettier (saltos de línea LF) y las reglas de ESLint; corre `npm run tipos`, `npm run lint` y `npm run formato:revisar` antes de abrir un PR.

### Decisiones técnicas

- **TypeScript sin compilar:** el servidor corre los `.ts` directamente con Node 22.18 o superior (no hay carpeta `dist`), con `--experimental-transform-types` porque usa `enum` (Node solo quita los tipos y un `enum` genera código) y el cliente lo entiende Vite. Como ninguno revisa los tipos, lo hace `npm run tipos` (`tsc --noEmit`); `npm run build` también lo corre antes de construir el cliente. Reglas activas: `strict` y `verbatimModuleSyntax` (los tipos se importan con `import type`).
- **Formato y saltos de línea:** `.prettierrc` fija LF y `.gitattributes` hace que Git guarde y entregue siempre LF, para evitar los avisos de CRLF en Windows. Los `.md` no se formatean a propósito, para no reescribir tablas.
- **Revalidación de la API:** el hook `cliente/src/useSalud.ts` consulta `/api/salud` al cargar y cada 10 segundos. No consulta con la pestaña oculta y actualiza al volver. Para probarlo, apaga la base (`npm run bd:apagar`) sin recargar la página: en menos de 10 segundos pasa a rojo y se recupera sola al volver a levantarla.
- **Sin ORM (Prisma) por ahora:** el esquema ya está escrito en SQL (`01-esquema.sql`) y lo verifican 113 pruebas directamente sobre la base. Un ORM obligaría a rehacer ambos. Queda abierto para decidirlo más adelante con el equipo.

## Inicio de sesión y roles

El servidor identifica a cada persona con una cookie de sesión (`relevo_sesion`, `HttpOnly`, 8 horas) y, en cada petición, vuelve a leer su cuenta en la base: desactivar una cuenta o cambiarle el rol surte efecto de inmediato. Los tres roles (`encargado`, `administrador` y `usuario`) pueden iniciar sesión; lo que puede hacer cada uno lo decide el servidor con `exigirRol(...)`. Explicación completa en el [manual de inicio de sesión y roles](docs/manual-inicio-sesion-y-roles.md).

El cliente incluye la pantalla de inicio de sesión: sin sesión muestra el login; con la contraseña temporal solo deja cambiarla; con sesión normal muestra el estado del servidor y la base, con el nombre y el rol de quien entró y un botón para cerrar sesión. Cada rol tiene su color (administrador índigo, encargado celeste, usuario verde; sin sesión, gris neutro) y la pantalla se adapta al tamaño de la ventana, del celular al monitor ancho. Para probarla, corre `npm run bd:semilla` y entra con una de las cuentas de desarrollo.

| Ruta | Qué hace |
|------|----------|
| `POST /api/auth/login` | Inicia sesión con `{ email, password }` y entrega la cookie |
| `POST /api/auth/logout` | Cierra la sesión (borra la cookie) |
| `GET /api/auth/yo` | Devuelve la cuenta de la sesión actual |
| `POST /api/auth/cambiar-password` | Cambia la contraseña con `{ passwordActual, passwordNueva }`; es lo único que permite el servidor mientras la contraseña sea temporal |

### Cuentas de desarrollo

`npm run bd:semilla` crea (o restablece) estas tres cuentas, una por rol. Son solo para desarrollo: el correo usa el dominio `.test`, que está reservado y nunca existirá de verdad, y el script se niega a correr con `NODE_ENV=production`. Las contraseñas son las de `.env.example`; si cambias las de tu `.env`, la semilla usa las tuyas.

| Rol | Correo | Contraseña |
|-----|--------|------------|
| Administrador | `administrador@relevo.test` | `Admin-Relevo-7391` |
| Encargado | `encargado@relevo.test` | `Encargado-Relevo-4852` |
| Usuario | `usuario@relevo.test` | `Usuario-Relevo-2064` |

Las tres entran directo. El cambio obligatorio de contraseña se prueba marcando una cuenta como temporal:

```bash
docker compose exec -T db psql -U relevo -d relevo -c "update relevo.usuario set debe_cambiar_password = true where email = 'usuario@relevo.test'"
```

Variables de `.env` (ver `.env.example`):

| Variable | Para qué sirve |
|----------|----------------|
| `REVISION_AUTOMATICA` | Con `no`, el servidor no ejecuta solo la revisión diaria (por defecto está encendida). La usan las pruebas e2e |
| `SESION_SECRETO` | Clave con la que se firman las sesiones (mínimo 32 caracteres). Obligatoria con `NODE_ENV=production` |
| `SEMILLA_PASSWORD_ADMINISTRADOR`, `SEMILLA_PASSWORD_ENCARGADO` y `SEMILLA_PASSWORD_USUARIO` | Contraseña de cada cuenta de desarrollo que crea `npm run bd:semilla` (`administrador@`, `encargado@` y `usuario@relevo.test`). Cada cuenta tiene la suya: la semilla se niega a repetirlas |

## Pruebas

Las dos necesitan la base levantada.

```bash
npm test
```

Pruebas del servidor: `/api/salud` responde 200 con la base conectada, 503 si la base no responde y 404 en rutas desconocidas; cada conexión usa el schema `relevo` y la zona horaria UTC; perder una conexión no tumba el servidor. También se prueban las contraseñas (`scrypt`), los tokens firmados, el inicio y cierre de sesión, el cambio de contraseña temporal, el límite de intentos, y los middlewares `autenticar` y `exigirRol` (401 sin sesión, 403 sin permiso, y que desactivar una cuenta o cambiarle el rol surte efecto sin esperar a que caduque el token).

```bash
npm run bd:pruebas
```

Pruebas del esquema: intentan romper cada regla del diccionario de datos y comprueban que la base lo impide. Corren en una transacción que termina en `ROLLBACK`, así que no dejan datos.

```bash
npm run build
npm run e2e
```

Pruebas de extremo a extremo (carpeta `e2e/`, con Playwright): un navegador real recorre las pantallas del cliente compilado contra el servidor y la base de verdad. Cubren el inicio de sesión, un préstamo y su devolución, el recorrido completo de un préstamo (crear el equipo, consultar, corregir, eliminar con motivo, devolver, la auditoría y lo que no ve un usuario sin permiso), enviar un equipo a mantenimiento y registrarlo, el historial de mantenimiento (con servicios, vacío, con error y de un equipo de baja) y los avisos de la revisión diaria (crearlos, el contador, repetir la revisión sin duplicar, que un préstamo devuelto desaparezca, y la franja cuando la última revisión falló, distinta para el administrador y el encargado). Necesitan el cliente compilado (`npm run build`), la base con el esquema y las tres variables `SEMILLA_PASSWORD_*` (con ellas crean las cuentas). Playwright arranca solo el servidor y el cliente en los puertos 3200 y 4173. Antes de la primera vez hace falta el navegador: `npx playwright install chromium`, o `E2E_CANAL=chrome` para usar el Chrome ya instalado. Escriben datos (equipos y préstamos), así que conviene apuntarlas a una base de pruebas (`PGDATABASE`) y no a la de desarrollo. En el CI corren en el job `e2e` de cada pull request.

Las pruebas del servidor incluyen una matriz de permisos (cada ruta de `/api` contra cada rol, que falla si se añade una ruta sin anotar) y carreras entre operaciones distintas sobre el mismo préstamo o equipo (devolver, corregir, eliminar, revisar, mantenimiento y baja).

Pendiente de cubrir en los siguientes issues: rechazo de préstamos duplicados desde el servidor (incluso concurrentes).

## Plan de trabajo (propuesta)

Detalle semana por semana en [docs/planificacion.md](docs/planificacion.md).

| Semana | Trabajo |
|--------|---------|
| 3 | Proyecto, esquema de datos, inicio de sesión y roles |
| 4 | Equipos (CRUD) · **Reunión 1** a mitad de semana |
| 5 | Préstamos con reglas de concurrencia · **Reunión 2** al final |
| 6 | Devoluciones, activos, devueltos y vencidos, mantenimiento |
| 7 | Historial de mantenimiento · **Reunión 3** a mitad de semana · inicio de la revisión diaria mínima |
| 8 (primera mitad) | Revisión diaria completa, pruebas de permisos y concurrencia, datos de demostración y ensayo · **Demo Day** |
