# Manual: inicio de sesión y roles (Issue #6)

Este manual explica qué se construyó para el Issue #6, **por qué existe cada pieza y qué pasaría si no estuviera**, y cómo comprobarlo tú mismo. Todas las salidas que aparecen son reales: salieron de correr el servidor y las pruebas.

## Resumen de lo que se agregó

| Pieza | Archivo | Para qué sirve |
|-------|---------|----------------|
| Contraseñas | `servidor/src/auth/contrasenas.ts` | Guardar y comprobar contraseñas sin guardar la contraseña |
| Tokens | `servidor/src/auth/tokens.ts` | La "credencial" que recibe el navegador al iniciar sesión |
| Acceso a `usuario` | `servidor/src/auth/usuarios.ts` | Buscar cuentas en la base |
| Middlewares | `servidor/src/auth/middleware.ts` | `autenticar` (¿quién eres?) y `exigirRol` (¿puedes?) |
| Rutas | `servidor/src/auth/rutas.ts` | `login`, `logout`, `yo`, `cambiar-password` |
| Validación | `servidor/src/auth/validacion.ts` | Los esquemas de **zod** y `validarLogin`, `validarCambioPassword` y `validarNuevoUsuario`: funciones puras que se prueban sin servidor |
| Errores | `servidor/src/errores.ts` | `mensajeDe`, `ErrorDeBd`, `MENSAJES_ERROR` (el mapa de código a mensaje) y el manejador final de Express |
| Configuración | `servidor/src/config.ts` | El secreto de las sesiones y sus reglas |
| Semilla | `servidor/src/semilla.ts`, `sembrar.ts` | Crear cuentas de prueba (`npm run bd:semilla`) |
| Pruebas | `servidor/pruebas/auth/*`, `config.test.ts`, `semilla.test.ts` | 69 pruebas nuevas |

---

## 1. Autenticación y autorización: dos preguntas distintas

- **Autenticación:** ¿quién eres? Se responde en el login, con correo y contraseña.
- **Autorización:** ¿qué puedes hacer? Se responde en **cada petición**, según tu rol.

El README ya decía: *"el servidor decide qué puede hacer cada rol; la interfaz solo oculta opciones"*. La razón: la interfaz corre en el navegador de la persona, y cualquiera puede saltársela y llamar a la API directamente (con `curl`, por ejemplo). Si el servidor no revisara el rol, ocultar un botón no protegería nada.

Por eso hay dos middlewares separados y siempre en este orden:

```ts
app.get('/ruta', autenticar(bd), exigirRol('administrador'), (req, res) => { ... });
```

`autenticar` averigua quién es. `exigirRol` decide si ese alguien puede pasar.

### 401 contra 403

| Código | Significa | Ejemplo |
|--------|-----------|---------|
| **401** | No sé quién eres | Sin cookie, cookie vencida, cuenta desactivada |
| **403** | Sé quién eres, pero no puedes | Un `usuario` pidiendo algo de administrador |

Distinguirlos le sirve al cliente: con 403 muestra "no tienes permiso"; con el 401 de `autenticar` vuelve a la pantalla de login.

Ojo: el login y el cambio de contraseña también responden 401 cuando la contraseña es incorrecta, y ahí la persona debe ver el error en el formulario, no ser expulsada. Por eso el 401 de `autenticar` lleva `codigo: 'SIN_SESION'`, y el cliente solo vuelve al login con ese código (Issue #24). Si la sesión estaba abierta, el login avisa "Tu sesión venció".

---

## 2. Contraseñas: nunca se guardan, se guarda su huella

### El problema
Si la tabla `usuario` guardara las contraseñas tal cual, quien lograra leer la base (una copia de seguridad perdida, un error) tendría todas las cuentas. Por eso la columna se llama `password_hash`: guarda una **huella** de la contraseña, no la contraseña.

### Qué es `scrypt`
Es una función que convierte una contraseña en una huella de forma que:
- **No se puede revertir:** de la huella no se obtiene la contraseña.
- **Es lenta y gasta memoria a propósito:** comprobar una contraseña tarda unas decenas de milisegundos. Para ti es imperceptible; para alguien que prueba millones de combinaciones, es carísimo.

### La sal
Antes de calcular la huella se mezcla la contraseña con 16 bytes aleatorios, la **sal**. Dos personas con la misma contraseña terminan con huellas distintas, y un atacante no puede usar tablas de huellas ya calculadas. Hay una prueba para esto: `dos hashes de la misma contraseña son distintos`.

### El formato guardado
```
scrypt$16384$8$1$<sal en base64>$<huella en base64>
```
Los números son los parámetros (`N`, `r`, `p`). Van **dentro** de la huella para que, si algún día se suben, las contraseñas viejas sigan funcionando. Ocupa unos 130 caracteres y la columna admite 255.

### Detalles que importan
- **`timingSafeEqual`** compara las huellas tardando lo mismo aunque difieran en el primer o en el último byte; una comparación normal podría delatar cuántos bytes coinciden midiendo el tiempo.
- Si una huella guardada está rota, `verificarPassword` devuelve `false` en lugar de lanzar un error: para quien inicia sesión es lo mismo que "no coincide".
- **Largo de la contraseña:** entre 10 y 128 caracteres. El máximo existe porque calcular `scrypt` cuesta; sin tope, alguien podría mandar contraseñas enormes para ocupar al servidor. Se valida **antes** de calcular nada (`una contraseña gigante se rechaza enseguida`).

---

## 3. La sesión: cookie con un token firmado

### El problema
HTTP no recuerda nada: cada petición llega sola. Después del login, el servidor necesita una forma de reconocerte en las siguientes.

### La solución elegida
Al iniciar sesión, el servidor te entrega un **token firmado** dentro de una **cookie**. El navegador la reenvía solo en cada petición.

El token (JWT, creado con la librería `jose`) tiene tres partes separadas por puntos. La del medio dice, en esencia:

```json
{ "ph": "9f2c…", "sub": "83", "iat": 1794602190, "exp": 1794630990 }
```

`sub` es tu id, `iat` cuándo se emitió y `exp` cuándo caduca (ambas en segundos desde 1970, o sea en UTC). `ph` es la **huella de tu contraseña** (un resumen SHA-256 del hash guardado); para qué sirve se explica en la sección 4. La **firma** (HS256) se calcula con el secreto del servidor: si alguien cambia aunque sea un carácter, la firma deja de coincidir y el token se rechaza. Nadie puede inventarse un token sin conocer el secreto.

> El token **no** guarda tu rol. El rol se lee de la base en cada petición (ver la sección 4).

### Las banderas de la cookie
| Bandera | Qué hace | Qué pasaría sin ella |
|---------|----------|----------------------|
| `HttpOnly` | El JavaScript de la página no puede leer la cookie | Un script malicioso colado en la página podría robar la sesión |
| `SameSite=Lax` | El navegador no la manda en peticiones que vienen de otros sitios | Otro sitio podría hacer que tu navegador ejecute acciones en Relevo sin que lo notes (CSRF) |
| `Max-Age=28800` | La cookie dura 8 horas | Quedaría abierta indefinidamente |
| `Path=/` | Vale para todo el sitio | — |
| `Secure` | Solo viaja por HTTPS | Se activa sola cuando `NODE_ENV=production` |

### El secreto
`SESION_SECRETO` en `.env`. En desarrollo hay uno de ejemplo para que todo funcione sin configurar nada. **En producción el servidor se niega a arrancar** si falta o tiene menos de 32 caracteres: arrancar con un secreto conocido permitiría fabricar sesiones de cualquiera. Esto está probado en `pruebas/config.test.ts`.

### Dos ataques que las pruebas cierran
- **`alg: none`:** un token que dice "no necesito firma". Se evita fijando el algoritmo permitido a `HS256` al verificar.
- **Token caducado o de otro secreto:** se rechazan; hay una prueba para cada uno.

---

## 4. `autenticar`: por qué se vuelve a leer la base en cada petición

Un token firmado es válido hasta que caduca. Eso tiene un problema: si desactivas una cuenta (`activo = false`) o le cambias el rol, el token viejo seguiría funcionando hasta 8 horas.

La solución: `autenticar` hace cuatro cosas en cada petición.
1. Lee la cookie y verifica la firma.
2. **Busca la fila de `usuario`** con el id del token.
3. Si no existe o `activo` es false, responde 401.
4. Compara la huella `ph` del token con la de la contraseña **actual** de la cuenta. Si no coinciden, 401. Si todo coincide, deja los datos frescos (incluido el **rol de la base**) disponibles para el resto de la petición.

Cuesta una consulta pequeña por petición, algo irrelevante a esta escala, y a cambio los cambios surten efecto **al instante**. Lo demuestran estas pruebas:
- `desactivar la cuenta surte efecto con el mismo token, sin esperar a que caduque`
- `exigirRol responde 403 si el rol no alcanza y 200 cuando el rol cambia`
- `cambiar la contraseña invalida las sesiones anteriores, aunque no hayan caducado`

### Por qué la huella de la contraseña (y qué problema resuelve)
Sin ella, un token robado seguiría sirviendo hasta 8 horas **aunque la víctima cambie su contraseña**, que es justo lo que haría al sospechar del robo. Con la huella, cambiar la contraseña cambia el hash guardado, la huella ya no coincide y todas las sesiones anteriores dejan de valer. Quien cambia la contraseña recibe en esa misma respuesta una sesión nueva, así que no se ve expulsado. Se eligió la contraseña y no `actualizado_en` para que un cambio de rol no cierre la sesión de nadie.

### Limitación conocida: el logout no revoca el token
Cerrar sesión borra la cookie del navegador, pero un token ya copiado seguiría siendo válido hasta caducar (8 horas) o hasta que la contraseña cambie. Es el precio de las sesiones sin estado en el servidor, que evitan agregar una tabla. Si se quisiera revocar al instante habría que guardar las sesiones en la base.


### Cuando la base falla
Si la consulta falla, la respuesta es **503 `Servicio no disponible`** (no 401: no es culpa de la persona) y el servidor sigue vivo. `autenticar` no tiene su propio `try/catch`: el error sigue su camino hasta el manejador final (ver *Errores siempre en JSON*).

---

## 5. Las rutas

| Ruta | Requiere sesión | Respuesta |
|------|-----------------|-----------|
| `POST /api/auth/login` | No | 200 con la cuenta y la cookie · 401 · 400 · 429 |
| `POST /api/auth/logout` | No | 204 y la cookie queda vacía |
| `GET /api/auth/yo` | Sí | 200 con la cuenta de la sesión |
| `POST /api/auth/cambiar-password` | Sí | 204 con una cookie nueva · 400 · 401 |
| `POST /api/usuarios` | Sí, solo administrador | 201 con la cuenta creada · 400 · 401 · 403 · 409 |

### El registro: `POST /api/usuarios`
Es la ruta que usa los tres middlewares en orden: `autenticar` (401 si no hay sesión), `exigirPasswordVigente` (403 si el administrador aún usa su contraseña temporal) y `exigirRol('administrador')` (403 si el rol no alcanza). El cuerpo lleva `nombre`, `email`, `rol` (`usuario`, `encargado` o `administrador`) y `passwordTemporal` (10 a 128 caracteres). La cuenta nace con `debe_cambiar_password = true`, así que quien la recibe debe cambiar la contraseña al entrar. Un correo repetido, aunque cambien las mayúsculas, responde 409. La contraseña se guarda con el mismo hash que el resto y nunca vuelve en la respuesta.

### El login, paso a paso
1. **Valida el cuerpo.** Debe traer `email` y `password` como texto, con largos razonables. Si no, 400. Esto va primero para no gastar `scrypt` en basura, y porque `{"email": {"$ne": 1}}` no debe llegar jamás a una consulta.
2. **Busca la cuenta** por correo, sin distinguir mayúsculas ni espacios (el índice único de la base es sobre `lower(email)`).
3. **Compara la contraseña.** Si el correo no existe, compara contra una huella falsa: así tarda lo mismo que con un correo real y nadie puede averiguar qué correos tienen cuenta midiendo tiempos.
4. **Un solo mensaje de error:** `Correo o contraseña incorrectos`, tanto si el correo no existe, como si la contraseña está mal o la cuenta está inactiva. Si dijera "ese correo no existe", cualquiera podría listar las cuentas.
5. **Si todo va bien:** actualiza `ultimo_acceso` (con `now()`, en UTC), firma el token (con la huella de la contraseña) y pone la cookie.

### Límite de intentos
`express-rate-limit` permite **10 intentos fallidos cada 15 minutos por dirección**; el siguiente recibe 429. Solo cuentan los fallidos: entrar bien no gasta intentos. Frena a quien prueba contraseñas una tras otra.

### Errores siempre en JSON
Sin ajuste, Express responde a un JSON roto con una **página HTML con la traza del error** (rutas de archivos incluidas). El manejador final, `manejarErrores` en `servidor/src/errores.ts`, lo cambia por `400 {"error": ...}`, `413` para cuerpos de más de 100 KB y `415` si el cuerpo llega con una codificación que el servidor no entiende. Cualquier otro error inesperado es un **500** sin detalles para quien llama.

### Cuando la base no responde: `ErrorDeBd`
Express 5 ya entrega al manejador final los errores de las funciones `async`, así que las rutas no necesitan un `try/catch` propio. Para que ese manejador sepa que el fallo vino de PostgreSQL, `crearApp` envuelve la base **una sola vez** con `conErroresDeBd`: todo error de una consulta sale como un `ErrorDeBd` y se responde **503**. El `ErrorDeBd` conserva el `code` y la `constraint` del error original, porque el código que espera un fallo concreto (por ejemplo "correo repetido", 23505) los necesita.

### `/api/salud` es pública, y por eso dice lo mínimo
Responde `{"servidor": "ok", "bd": "conectada"}` (o 503 con `"sin conexión"`). Nunca el nombre de la base ni cuántas tablas tiene: sería información gratis para cualquiera con `curl`. El cliente solo la muestra con sesión, pero eso no protege nada; protege lo que decide el servidor.

---

## 6. Contraseña temporal

El esquema trae `debe_cambiar_password`: es `true` mientras la cuenta use la contraseña temporal con la que se creó. Sin efecto real, esa bandera sería decoración. Con este diseño:

- `autenticar` expone la bandera.
- `exigirPasswordVigente` es un tercer middleware que responde `403 { codigo: 'CAMBIAR_PASSWORD' }` mientras siga activa. Las rutas de negocio futuras lo llevarán junto a `autenticar`.
- `GET /yo` y `POST /cambiar-password` **no** lo llevan: son justo lo que hay que poder usar con la contraseña temporal.
- Al cambiarla, la bandera pasa a `false`. La contraseña nueva debe tener 10 a 128 caracteres y ser distinta de la actual, y se exige la actual como prueba de que quien cambia es quien dice ser. Además, al cambiarla se cierran todas las demás sesiones de la cuenta y quien la cambió recibe una cookie nueva (sección 4).

---

## 7. Cuentas de desarrollo: `npm run bd:semilla`

Crea (o restablece) tres cuentas, una por rol. **Cada una tiene su propia contraseña**, en su variable de tu `.env`: `SEMILLA_PASSWORD_ADMINISTRADOR`, `SEMILLA_PASSWORD_ENCARGADO` y `SEMILLA_PASSWORD_USUARIO`. Compartir una contraseña entre roles es un mal hábito aunque sea de prueba (quien conozca una entraría a todas), así que la semilla **se niega a correr si dos contraseñas son iguales** y exige que las tres estén definidas con 10 a 128 caracteres.

| Correo | Rol | Contraseña temporal |
|--------|-----|---------------------|
| `administrador@relevo.test` | administrador | No |
| `encargado@relevo.test` | encargado | No |
| `usuario@relevo.test` | usuario | No |

Las tres entran directo, porque para desarrollo es lo cómodo. **El cambio obligatorio sigue funcionando** para las cuentas que se creen con la contraseña temporal por defecto del esquema (`debe_cambiar_password = true`), que es el caso real cuando un administrador cree una cuenta nueva. Si quieres ver esa pantalla, marca una cuenta como temporal y entra con ella:

```bash
docker compose exec -T db psql -U relevo -d relevo -c "update relevo.usuario set debe_cambiar_password = true where email = 'usuario@relevo.test'"
```

`npm run bd:semilla` la deja otra vez sin contraseña temporal.

Se puede repetir sin duplicar cuentas. El dominio `.test` está reservado por estándar: esos correos nunca existirán de verdad. El script **se niega a correr con `NODE_ENV=production`**, porque son cuentas con contraseña conocida.

---

## 8. Recorrido real

Servidor arrancado con `npm run start -w servidor` y consultado con `curl`. (El token se acortó con `…`.)

**1. Login del administrador**
```
HTTP/1.1 200 OK
Set-Cookie: relevo_sesion=eyJhbGciOiJIUzI1NiJ9.…; Max-Age=28800; Path=/; Expires=…; HttpOnly; SameSite=Lax

{"usuario":{"id":83,"nombre":"Administrador de prueba","email":"administrador@relevo.test","rol":"administrador"},"debeCambiarPassword":false}
```
Obsérvese que la respuesta **no** incluye la huella de la contraseña.

**2. `GET /yo` con la cookie → 200** con los mismos datos. **3. Sin cookie →**
```
HTTP/1.1 401 Unauthorized
{"error":"Inicia sesión para continuar","codigo":"SIN_SESION"}
```

**4 y 5. Contraseña incorrecta y correo inexistente: exactamente la misma respuesta**
```
HTTP/1.1 401 Unauthorized
{"error":"Correo o contraseña incorrectos"}
```

**6. JSON roto** (antes habría sido una página HTML con la traza)
```
HTTP/1.1 400 Bad Request
{"error":"Datos de inicio de sesión inválidos"}
```

**7. Login del usuario:** `"debeCambiarPassword":true`.

**8. Cambiar a una contraseña de 9 caracteres**
```
HTTP/1.1 400 Bad Request
{"error":"La contraseña nueva debe tener entre 10 y 128 caracteres"}
```

**9. Cambio válido → `204 No Content`.** **10. `GET /yo` después →** `"debeCambiarPassword":false`.

**11. Logout**
```
HTTP/1.1 204 No Content
Set-Cookie: relevo_sesion=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax
```
La cookie queda vencida (año 1970) y el navegador la borra. **12. `GET /yo` después → 401.**

---

## 9. Pruebas

```bash
npm test
```

130 pruebas del servidor (7 que ya existían, 73 del login y el registro y 50 del inventario de equipos, sección 13) y 15 del cliente (sección 13). Cada archivo del servidor y lo que protege:

| Archivo | Qué comprueba |
|---------|---------------|
| `contrasenas.test.ts` | Formato del hash, sal distinta, verificación, hash roto sin error, huella de la contraseña |
| `config.test.ts` | Producción sin secreto no arranca; secreto de 31 caracteres no sirve |
| `tokens.test.ts` | Ida y vuelta con la huella, token alterado, otro secreto, caducado, `alg: none`, basura |
| `usuarios.test.ts` | Búsqueda sin importar mayúsculas, `ultimo_acceso`, cambio de contraseña |
| `middleware.test.ts` | 401, 403, revalidación al desactivar, cambiar de rol o cambiar la contraseña, cookie basura, base caída |
| `rutas.test.ts` | Login, errores idénticos, cuerpos malos, contraseña gigante, `yo`, logout, cambio de contraseña (con cierre de sesiones viejas), 415, límite de intentos |
| `usuarios-rutas.test.ts` | Registro: 401, 403 por rol y por contraseña temporal, creación con hash y rastro en la auditoría, 409 y 400 |
| `validacion.test.ts` | `validarNuevoUsuario`, `validarLogin` y `validarCambioPassword` con valores sueltos, sin servidor: datos limpios, roles, nombre, correo y contraseñas |
| `errores.test.ts` | `mensajeDe`, `ErrorDeBd` (conserva `code` y `constraint`) y `conErroresDeBd` |
| `salud.test.ts` | `/api/salud` responde solo `servidor` y `bd`, y 503 si la base cae |
| `semilla.test.ts` | Tres cuentas, repetible, cada una con su propia contraseña, se niega a repetirlas |
| `equipos/equipos.test.ts` | Inventario de equipos por HTTP: permisos, crear, editar, eliminar, dar de baja y auditoría (sección 13) |
| `equipos/validacion.test.ts` | `validarEquipoNuevo`, `validarCambiosEquipo`, `validarMotivoBaja`, `validarFiltros` y `leerIdEquipo` con valores sueltos, sin servidor (sección 13) |
| `equipos/datos.test.ts` | El reintento del número automático, con una base falsa que siempre choca (sección 13) |

**Las pruebas no dejan datos:** cada archivo crea cuentas con una etiqueta propia y las borra al terminar (hay una comprobación de que no quedan filas `prueba-%`). Las rutas que prueban `exigirRol` viven solo en las pruebas, en una mini aplicación; el servidor real no tiene rutas de demostración.

Pruebas del esquema (no cambiaron): `npm run bd:pruebas` → 113 correctas.

---

## 10. Antes de abrir un PR

```bash
npm run tipos
npm run lint
npm run formato:revisar
npm test
```

Las pruebas necesitan la base levantada y las variables `SEMILLA_PASSWORD_*` en tu `.env` (copiadas de `.env.example`).

## 11. Limitaciones conocidas

- **El logout no revoca el token** ya emitido (sección 4). Cambiar la contraseña sí cierra todas las sesiones.
- **Detrás de un proxy en producción** hay que activar `trust proxy` en Express. Si no, el límite de intentos vería a todo el mundo como una sola dirección y bloquearía a todos a la vez.
- **El límite de intentos es por dirección, no por cuenta.** Frena a quien prueba muchas contraseñas desde un mismo lugar, pero no un ataque repartido entre muchas direcciones.
- **Los errores 400 comparten un mensaje** pensado para el login (`Datos de inicio de sesión inválidos`). Las rutas de negocio futuras podrán querer su propio mensaje.
- **El cliente no tiene pruebas automáticas**, porque el proyecto no trae un corredor de pruebas para React. La pantalla de login se comprobó con `tsc`, ESLint, Prettier, `npm run build` y haciendo clic en el navegador con las tres cuentas.
- **No hay prueba automática** de que un correo inexistente tarda lo mismo que uno real: una prueba de tiempos sería inestable. La igualación está en el código (`obtenerHashFalso`) y se explica en la sección 5.

---

## 12. La pantalla de login (cliente)

### Qué se ve según la sesión
| Situación | Pantalla |
|-----------|----------|
| Cargando | "Comprobando la sesión…" |
| Sin sesión | Tarjeta de **Iniciar sesión** |
| Sesión con contraseña temporal | Solo **Cambia tu contraseña** (lo mismo que impone el servidor) |
| Sesión normal | Barra con tu nombre, tu rol y **Cerrar sesión**, y debajo el estado del servidor y la base (solo "en marcha" y "conectada") |

### Cómo está armada
- **`useSesion.ts`** es el único lugar que habla con `/api/auth/*`. Ofrece `iniciarSesion`, `cerrarSesion` y `cambiarPassword`, y guarda el estado (`cargando`, `sin-sesion` o `activa`).
- **`Login.tsx` y `CambiarPassword.tsx`** son los formularios. Los marcos y campos que comparten viven en `components/formulario.tsx`, para que se vean igual y no se repita el mismo marcado. La carpeta `components/` guarda las piezas reutilizables.
- **`App.tsx`** decide qué pantalla mostrar mirando solo el estado de la sesión (un `switch`). Cada pieza vive en su archivo: `components/BarraDeSesion`, `components/PanelEstado` (que **solo se monta con sesión iniciada**: sin sesión no se consulta `/api/salud` cada 10 segundos para nada), `BotonPrimario` y `Centrado` en `components/formulario.tsx`, y `useSalir`, que avisa si el cierre de sesión falló.

### Por qué el cliente nunca ve el token
La cookie es `HttpOnly`, así que el JavaScript de la página no puede leerla. El cliente no guarda nada: al abrir la página pregunta `GET /api/auth/yo` y el navegador manda la cookie solo. Por eso recargar la página no te saca de la sesión, y por eso cerrar sesión consiste en pedirle al servidor que borre la cookie. **Si el servidor no confirma el cierre** (no hay red o responde un error), la sesión **se queda abierta en pantalla** y se muestra "No se pudo cerrar la sesión. Inténtalo de nuevo": cerrarla en pantalla mientras la cookie sigue vigente engañaría a la persona. Es más seguro que guardar un token en `localStorage`, donde cualquier script de la página podría leerlo.

### Los mensajes de error
El servidor ya manda un mensaje claro en cada error, así que el cliente solo lo muestra (`role="alert"` para que los lectores de pantalla lo anuncien). Dos casos los pone el cliente: 503 ("El servidor no está disponible") y cuando el servidor no responde ("Sin respuesta del servidor").

### Validar dos veces
El formulario de cambio de contraseña avisa antes de enviar si la nueva es muy corta o larga, igual a la actual o no coincide con la repetida. Es solo comodidad: **el servidor repite todas las comprobaciones**, porque el cliente se puede saltar con `curl`.

### Detalle de accesibilidad
Los campos llevan `autoComplete` correcto (`username`, `current-password`, `new-password`) para que el gestor de contraseñas del navegador sepa qué guardar y qué sugerir.

### Un color por rol, sin repetir código
Administrador **índigo** (azul violáceo), encargado **celeste**, usuario **verde**, y gris neutro sin sesión (para que el login no se confunda con el celeste del encargado). Se hace con tres piezas:

1. **`App.css`** define una escala de colores genérica, `tema-50` a `tema-950`, y cuatro bloques `[data-tema='...']` que dicen qué paleta de Tailwind es cada uno (`indigo`, `sky`, `emerald`, `slate`).
2. **Los componentes** no mencionan ningún color concreto: usan `bg-tema-50`, `text-tema-900`, `border-tema-200`, etc.
3. **`App.tsx`** pone `data-tema` en `<html>` según el rol de la sesión (`document.documentElement.dataset.tema`).

Así, cambiar de rol cambia toda la pantalla sin tocar un solo componente, y agregar un cuarto rol o cambiar un color es editar un bloque de `App.css`. El tema va en `<html>` y no en `<main>` para que pinte también el fondo de toda la ventana. Los indicadores de estado (punto verde o rojo) **no** usan el tema: verde significa "bien" y rojo "mal" en cualquier rol.

### Que se adapte a la pantalla
Antes la página era una columna fija de unos 570 píxeles. Ahora:
- El contenido usa todo el ancho disponible hasta un máximo (`max-w-6xl`), con márgenes que crecen según el tamaño (`px-4`, `sm:px-6`, `lg:px-10`).
- Los textos de la cabecera y los espacios crecen en pantallas medianas y grandes.
- Las tarjetas de estado pasan de una columna (celular) a dos (`md:grid-cols-2`, desde 768 px).
- El alto usa `min-h-dvh` ("alto dinámico de la ventana"), que en el celular descuenta la barra del navegador. Con `min-h-screen` el contenido quedaba tapado por ella.
- Los formularios se centran en el espacio que queda bajo la cabecera, sea cual sea la ventana.

Se comprobó midiendo en el navegador (sin desborde horizontal en 375, 768 y 1024 píxeles de ancho).

### Lo que se comprobó con clics reales
Contraseña equivocada (error rojo y se conserva el correo) · login del administrador · recargar la página (sigue dentro) · cerrar sesión · login de una cuenta marcada con contraseña temporal (solo aparece el cambio) · contraseña corta, no coincidentes y cambio válido, tras el cual entra con su rol.

---

## 13. Inventario de equipos (`/api/equipos`)

Issue #7. Todas las rutas pasan por `autenticar` (401), `exigirPasswordVigente` (403) y un rol: **consultar** es del encargado y el administrador; **cambiar** el inventario es solo del administrador. El usuario no consulta el inventario.

| Ruta | Quién | Respuesta |
|------|-------|-----------|
| `GET /api/equipos` | Encargado, administrador | 200 con la lista; filtros `?tipo=` y `?estado=` (400 si el estado no existe) |
| `GET /api/equipos/tipos` | Encargado, administrador | 200 con el catálogo de tipos |
| `GET /api/equipos/:id` | Encargado, administrador | 200 · 404 |
| `POST /api/equipos` | Administrador | 201 · 400 · 409 |
| `PATCH /api/equipos/:id` | Administrador | 200 · 400 · 404 · 409 |
| `DELETE /api/equipos/:id` | Administrador | 204 · 404 · 409 (tiene historial) |
| `POST /api/equipos/:id/baja` | Administrador | 200 · 400 (sin motivo) · 404 · 409 |
| `POST /api/equipos/:id/mantenimiento/envio` | Encargado y administrador | 200 · 404 · 409 (prestado, de baja o ya en mantenimiento) |
| `POST /api/equipos/:id/mantenimiento` | Encargado y administrador | 201 con `{ equipo, mantenimiento }` · 400 (fecha o descripción) · 404 · 409 (prestado o de baja) |

### Crear y editar
Un equipo se identifica por su **tipo y su número** (la «laptop 12»). Al crear, si no se manda `numero`, el servidor asigna el mayor de ese tipo + 1. Los campos opcionales son `numeroSerie`, `frecuenciaMantenimientoMeses`, `ultimoMantenimiento` y `proximoMantenimiento`; al editar, mandar `null` los vacía.

**El número automático, dos decisiones** (explicadas también sobre `crearEquipo`):

- **El número de un equipo eliminado sí puede volver a usarse.** Solo se elimina un equipo sin historial, o sea uno creado por error, así que no hay registros que confundir. Un equipo dado de baja conserva su fila y su número para siempre. En la auditoría, cada equipo eliminado se distingue por `registro_id`, su id, que la base nunca reutiliza.
- **Dos altas a la vez:** si dos administradores crean un equipo del mismo tipo sin número, los dos calculan el mismo y el índice único rechaza al segundo. Como ese número no lo eligió la persona, el servidor reintenta una vez. Si el número lo escribió la persona, el choque es real y se responde 409.

- El **estado nunca se fija desde fuera**: un equipo nace `disponible`. Lo cambiarán los préstamos, el mantenimiento y la baja.
- Un número repetido dentro del tipo, o un número de serie repetido, responde **409**. Lo garantizan los índices únicos de la base, aunque dos peticiones lleguen a la vez.
- Las fechas de mantenimiento son `DATE` y viajan como texto `AAAA-MM-DD`. Se piden con `::text` para que la zona horaria del servidor no pueda correr la fecha un día. El próximo mantenimiento debe ser posterior al último.
- Un equipo **de baja ya no se edita** (409).

### Eliminar o dar de baja
La regla del proyecto: **sin historial se elimina; con historial se da de baja**.

- **Eliminar** borra el equipo y anota `eliminar_equipo` en la auditoría, en **una sola sentencia** SQL (un `DELETE` dentro de un `WITH` que alimenta el `INSERT` de la auditoría): o ocurre todo o no ocurre nada. Los préstamos y mantenimientos apuntan al equipo con `ON DELETE RESTRICT`, así que la propia base impide borrar uno con historial y el servidor responde 409 sugiriendo la baja.
- **Dar de baja** exige un **motivo** (no puede ser solo espacios). Pone el estado `de_baja` con su fecha y anota `baja_equipo` en la auditoría con el motivo y quién lo hizo. El historial se conserva. Un equipo `prestado` no se da de baja (409): primero se registra la devolución.

### La pantalla
Sigue el boceto del proyecto (carpeta *Relevo-mockups*): barra lateral con el logo, la navegación y la cuenta, las tipografías Archivo, Instrument Sans e IBM Plex Mono, y un color de acento por rol (administrador teal, encargado índigo). La barra muestra las secciones del rol (ver la sección 14); Avisos, Cuentas y las demás se agregan cuando existan sus pantallas. El usuario conserva la pantalla de antes, porque no consulta el inventario.

- **Administrador, Equipos:** tabla con búsqueda, estado, quién lo tiene (*Con*, desde el Issue #8), próximo mantenimiento y número de préstamos. En cada fila se ofrece **solo la acción que cabe**: *Eliminar* si no tiene historial, *Dar de baja* si lo tiene, y ninguna si está prestado (primero se devuelve) o ya de baja. Para eso cada equipo trae del servidor su número de **préstamos** y si **tieneHistorial** (préstamos o mantenimientos). Es solo comodidad de la pantalla: el servidor aplica la misma regla. *Nuevo equipo* y *Editar* abren una página con una **vista previa de la tarjeta**; *Dar de baja* y *Eliminar* abren una ventana emergente con el motivo obligatorio o la confirmación.
- **Encargado, Inventario:** una tarjeta por equipo (con las acciones de mantenimiento de abajo; lo demás lo cambia el administrador), filtros por tipo con su cantidad («Laptop · 5», sin plural: los tipos vienen de la base y una regla de plurales fallaría con los nuevos) y búsqueda.
- **Cómo está organizado:** qué se ve sin sesión lo decide `pantallaPara(sesion)` (`pantalla.ts`) y, con sesión, la dirección (sección 14), qué acción ofrece cada fila lo decide `accionDe(equipo)` (`acciones.ts`), y todas las llamadas al servidor pasan por `pedir()` (`api.ts`). Las piezas reutilizables viven en `components/`.
- **Fuera de este issue:** la ficha del equipo, que depende del mantenimiento.

El estado se muestra con texto y un símbolo además del color, y las ventanas usan el `<dialog>` del navegador, que deja el foco dentro y se cierra con Escape.

### Mantenimiento (Issue #12)
Hasta aquí el mantenimiento era solo dos fechas que el administrador escribía al editar un equipo. Ahora hay dos acciones, para el **encargado y el administrador** (es trabajo del día a día, no un cambio del inventario), y salieron en tres PRs apilados (#30, #31 y este).

- **Enviar a mantenimiento** (`POST /api/equipos/:id/mantenimiento/envio`): un equipo `disponible` pasa a `en_mantenimiento` y deja de poder prestarse. Una sola sentencia con la condición en el `where`: dos envíos a la vez dan un 200 y un 409. 409 si está prestado (primero se devuelve), de baja o ya en mantenimiento. Las fechas no cambian.
- **Registrar mantenimiento** (`POST /api/equipos/:id/mantenimiento`, `{ fecha, descripcion }`): anota un mantenimiento **ya hecho**. En una sola sentencia inserta la fila en `mantenimiento`, mueve el último mantenimiento del equipo, calcula el próximo y lo deja `disponible` (venía de `en_mantenimiento`, o era un mantenimiento preventivo de uno disponible). La fila del equipo se bloquea (`for update`): dos registros a la vez se aplican uno tras otro. Un equipo prestado o de baja responde 409.
- **Cómo se calculan las fechas**, con F la fecha del mantenimiento: si F no es anterior al último (o no había), el último pasa a ser F y el próximo es F + la frecuencia en meses (31 mar + 6 meses = 30 sep). Sin frecuencia, el próximo que había se conserva si sigue siendo posterior a F; si no, queda vacío (la base exige próximo > último). Si F es anterior al último (algo viejo que se anota tarde), solo entra al historial y las fechas no retroceden.
- **Validación:** `fecha` real y no futura (un día de margen: el servidor cuenta el día en UTC y quien registra puede estar en una zona donde ya es «mañana»); `descripcion` obligatoria, de hasta 500 caracteres.
- **En la pantalla:** cada tarjeta del inventario (encargado) y cada fila de Equipos (administrador) muestra «últ. 10 ene · próx. 5 jul» (con el año si son de años distintos: «2 dic · 2 dic» parecería la misma fecha) y ofrece **solo lo que cabe** (`mantenimientoDe` en `acciones.ts`): disponible, las dos acciones; en mantenimiento, solo registrar; prestado o de baja, ninguna. *Enviar a mant.* pide una confirmación; *Registrar mant.* abre una ventana con la fecha (hoy por defecto, no futura), qué se le hizo, y un texto que dice qué pasará con ese equipo (su frecuencia, y que quedará disponible). Si el servidor rechaza la acción (por ejemplo, el equipo se prestó mientras tanto), el error se muestra dentro de la ventana, que sigue abierta.
- **Pruebas:** 19 en el servidor (8 de enviar, 11 de registrar, con la base real) y 7 en el cliente (`mantenimientoDe` y `textoMantenimiento`). Lo que sigue pendiente es el historial por equipo (#13) y la revisión diaria con avisos (#14).

### Pruebas
`servidor/pruebas/equipos/equipos.test.ts` (32 pruebas): permisos de cada rol en cada ruta (incluido el administrador con contraseña temporal), crear con datos válidos e inválidos, duplicados, dos altas a la vez sin número, editar (también a un tipo que no existe), eliminar con y sin historial, que el número de un equipo eliminado vuelve a usarse, baja con motivo, repetida y de un equipo prestado, el contador de préstamos y de historial, que la auditoría guarde lo esperado y que *Con* sea la persona del préstamo abierto.

`servidor/pruebas/equipos/datos.test.ts` (2 pruebas): el reintento del número automático con una base falsa, para que el choque ocurra siempre y no solo cuando dos peticiones coinciden por casualidad; y que un número escrito por la persona no se reintenta.

`servidor/pruebas/equipos/validacion.test.ts` (17 pruebas): la validación, escrita con zod igual que la de cuentas, con valores sueltos: tipo obligatorio, número entero, serie y frecuencia que aceptan `null`, fechas que existen de verdad (`z.iso.date()`: el 2026-02-30 no), el orden de las fechas, una edición sin cambios, el motivo de la baja, los filtros de la lista y el id de la URL. Los tipos de los datos validados salen de los esquemas (`z.infer`); los estados y los límites de las columnas están en `servidor/src/equipos/modelo.ts`; la función `leer`, el tipo `Lectura` y `MAX_ENTERO_BD` viven en `servidor/src/validacion.ts`.

`cliente/pruebas/` (15 pruebas, con `node --test`, sin navegador): `pantallaPara` para cada sesión y rol, `accionDe` para cada estado, `etiquetaDeTipo`, `resumen` y `pedir()` con un `fetch` falso (JSON, 204, errores, sin red y un 200 que no es JSON, que no debe romper la pantalla).

`App` dibuja la pantalla con un `switch` exhaustivo: el `default` asigna la pantalla a una variable `never`, así que si se agrega una pantalla nueva y se olvida dibujarla, TypeScript lo marca al compilar en vez de mostrar una página vacía.

## 14. Préstamos (`/api/prestamos`)

Issue #8. Todas las rutas pasan por `autenticar` (401 con `codigo: 'SIN_SESION'`), `exigirPasswordVigente` (403) y el rol: el **encargado** y el **administrador** registran, consultan, corrigen y eliminan; el usuario no entra (403).

| Ruta | Respuesta |
|------|-----------|
| `GET /api/prestamos` | 200 con una página de la lista: abiertos primero (del que vence antes al que vence después), luego devueltos; admite `estado`, `q`, `pagina` y `hoy` (ver «Devolver y consultar por estado») · 400 |
| `GET /api/prestamos/:id` | 200 · 404 (también si el id no es un número) |
| `POST /api/prestamos` | 201 · 400 · 409 |
| `PATCH /api/prestamos/:id` | 200 · 400 · 404 · 409 (ya devuelto) |
| `DELETE /api/prestamos/:id` | 200 · 400 (sin motivo) · 404 · 409 (ya devuelto) |
| `POST /api/prestamos/:id/devolucion` | 200 · 400 (fecha futura, anterior a la salida o inválida) · 404 · 409 (ya devuelto) |
| `GET /api/personas` | 200 con los nombres que ya recibieron equipo, para sugerirlos |

### Registrar
El cuerpo lleva `equipoId`, `persona` (el nombre de quien recibe), `fechaSalida`, `fechaPrevista` y una `nota` opcional.

- **Quien recibe es una `persona`, no una cuenta.** Si el nombre ya existe, sin importar mayúsculas ni espacios repetidos, se reutiliza; si no, se crea. Así «ana  pérez» y «Ana Pérez» son la misma persona.
- **La salida puede ser de hoy o de los 7 días anteriores**, para anotar tarde un préstamo que ya ocurrió. El servidor no sabe en qué zona horaria está quien registra, así que acepta un día de margen a cada lado; el formulario limita la ventana exacta con la fecha local.
- **La fecha prevista es posterior a la salida.** Lo avisa el formulario, lo comprueba el servidor y lo impone la base (`prestamo_fechas_ck`).
- **La salida no puede ser anterior a la última devolución del equipo.** El índice «un equipo, un préstamo abierto» solo protege los préstamos *abiertos*; sin esta regla, anotar tarde podría dejar un historial que diga que el equipo estuvo con dos personas a la vez (409: «Este equipo se devolvió el 3 dic 2026: la salida no puede ser anterior»).
- **Un equipo que no existe responde 400** (el dato inválido viene en el cuerpo, igual que un tipo inexistente al crear un equipo). Esa respuesta lleva `codigo: 'EQUIPO_NO_EXISTE'`: el cliente decide con el código (recargar su lista de equipos) y no con el texto, para que el mensaje se pueda reescribir sin romper nada, igual que `SIN_SESION` en `api.ts`. Uno prestado, en mantenimiento o de baja responde **409** «El equipo ya no está disponible».
- **Todo o nada, en una sola sentencia.** `registrarPrestamo` pasa el equipo a `prestado` solo si estaba `disponible`, crea la persona si hace falta e inserta el préstamo, todo dentro de un `WITH`. `ConsultaBd` no ofrece `BEGIN`/`COMMIT`, pero PostgreSQL ejecuta cada sentencia de forma atómica: si el equipo ya no está libre, no se crea ni la persona. Es la misma técnica que «dar de baja» en equipos.

### Corregir
Corregir es cambiar la **fecha prevista** y/o la **nota** de un préstamo **abierto** (un préstamo devuelto responde 409). Cambiar el equipo o la persona no se permite: si se registró mal, se elimina (ver «Eliminar») y se registra de nuevo.

- Si la fecha prevista cambia, la misma sentencia anota `corregir_fecha` en la auditoría con `datos = { fecha_prevista: { antes, despues } }` y el `motivo`, que es opcional. Cambiar solo la nota no se audita.
- La nueva fecha no tiene límite hacia atrás (corregir sirve para arreglar registros); basta con que siga siendo posterior a la salida.

### Eliminar (Issue #10)
`DELETE /api/prestamos/:id` con `{ "motivo": "..." }`. Sirve para un préstamo que se registró **por error** (equipo o persona equivocados) y que **no tiene devolución**. Si ya se devolvió, es historia real y responde 409 «El préstamo ya se devolvió y no se puede eliminar».

- **El motivo es obligatorio.** Se recorta; vacío, solo espacios o más de 500 caracteres es 400. No es un capricho de la pantalla: la base misma lo exige (`auditoria_motivo_ck`) cuando la acción es `eliminar_prestamo`.
- **Todo o nada, en una sola sentencia**, igual que «eliminar equipo»: un `WITH` borra el préstamo (`where fecha_devolucion is null`), deja el equipo `disponible` y escribe en `auditoria`. Si algo falla, no pasa nada de lo demás; si el préstamo ya no existe, no se escribe auditoría.
- **Qué queda en la auditoría:** `accion = 'eliminar_prestamo'`, `registro_id` = id del préstamo, quién lo eliminó, el motivo y los datos mínimos (`equipo_id`, `persona` (el nombre), `fecha_salida`, `fecha_prevista`, `registrado_por` (el nombre) y `registrado_por_id`, porque un nombre puede cambiar y el id sigue identificando a la cuenta). Como el préstamo ya no existe, estos datos son lo único que queda de él.
- **Dos eliminaciones a la vez:** la segunda espera el bloqueo de la fila, ya no la encuentra y responde 404; una sola fila de auditoría.
- **La persona sin uso se borra** (si no tiene otros préstamos ni cuenta): si el error fue escribir mal el nombre, ese nombre mal escrito no sigue saliendo en las sugerencias de «Recibe». Es un segundo paso, aparte: si otro registro acaba de usar a esa persona, la base no deja borrarla (llave foránea) y ese error se ignora, así que nunca estorba a un registro simultáneo. Cualquier otro fallo de ese paso solo se anota en el log, porque el préstamo ya está eliminado y auditado: responder 500 haría creer que no se eliminó.
- **En la pantalla:** el botón «Eliminar por error» del detalle (solo con el préstamo abierto) abre la ventana del boceto, con el motivo obligatorio. Si sale bien, se vuelve a la lista con el aviso «Préstamo PR-… eliminado. El equipo quedó disponible.»; si el servidor lo rechaza (por ejemplo, alguien lo devolvió mientras tanto), el error se ve dentro de la ventana y la pantalla se pone al día: con un 404 (otra persona ya lo eliminó) se vuelve a la lista, y con un 409 se cierra la ventana (su botón solo podría fallar otra vez), se recarga el detalle, que deja de ofrecer «Eliminar por error», y el motivo queda como aviso en la página.

![Ventana para eliminar un préstamo con motivo](capturas/22-eliminar-prestamo.jpg)

### Navegación con direcciones (React Router)
Desde este issue la aplicación usa **React Router**: cada pantalla tiene su dirección, así que funcionan el botón «atrás», recargar la página y los enlaces a un préstamo.

| Dirección | Administrador | Encargado |
|-----------|---------------|-----------|
| `/` | va a `/equipos` | va a `/inventario` |
| `/equipos` | Equipos | va a `/inventario` |
| `/inventario` | va a `/equipos` | Inventario |
| `/prestamos` | Lista | Lista |
| `/prestamos/nuevo` | Registrar | Registrar |
| `/prestamos/:id` | Detalle | Detalle |

El usuario sigue viendo el estado del servidor en `/`, y cualquier otra dirección lo lleva ahí. Sin sesión, el login (o el cambio de contraseña temporal) se dibuja **sin cambiar la dirección**: al entrar, la persona llega a la página que había pedido. Las secciones de cada rol están en `cliente/src/navegacion.ts`; `App` solo crea rutas para ellas, así que la dirección de otro rol lleva al inicio. Quien decide de verdad los permisos sigue siendo el servidor.

### Las pantallas
Siguen los bocetos 07, 09, 10, 11 y 20.

- **Lista:** equipo, con quién está, salida, vencimiento y estado («Quedan 3 días», «Vence hoy», «2 días tarde», «Devuelto»), calculado con la fecha **local** de quien mira. Filtros por estado con su conteo, buscador por equipo o persona sin importar mayúsculas ni acentos, y páginas de 20 (ver «Devolver y consultar por estado»).
- **Registrar:** los equipos disponibles como fichas, «Recibe» con sugerencias de los nombres existentes, fechas con su ventana permitida y una vista previa del comprobante (`PR-····` hasta guardar). El botón se desactiva mientras se envía, así que un doble clic no registra dos veces. Si alguien se adelantó con el equipo, sale la ventana «acaba de salir» (ver abajo) y se recargan los disponibles.
- **Confirmación:** justo después de registrar, el detalle muestra primero «Préstamo registrado» con el comprobante. «Ver préstamo» la quita; al recargar también se ve el detalle normal.
- **Detalle:** número grande del equipo, responsable, fechas, nota y quién lo registró. «Corregir fecha o nota» abre una ventana con la fecha prevista, la nota y el motivo. «Eliminar por error» abre la ventana de eliminar (solo si el préstamo está abierto). «Registrar devolución» abre su ventana (solo si el préstamo está abierto); en un préstamo devuelto, el detalle muestra la devolución real, las observaciones y quién la registró.

Capturas: `docs/capturas/17-prestamos.jpg`, `18-registrar-prestamo.jpg`, `19-prestamo-registrado.jpg`, `20-detalle-prestamo.jpg`, `21-alguien-se-adelanto.jpg`, `22-eliminar-prestamo.jpg` y `23-devolver-prestamo.jpg`.

### Un equipo, un préstamo abierto (Issue #9)
Es la regla que nunca se recorta: si un equipo pudiera tener dos préstamos abiertos, tendría dos responsables y Relevo dejaría de saber quién lo tiene.

- **Quién la garantiza.** Dos barreras: la sentencia única de `registrarPrestamo`, que solo pasa el equipo a `prestado` si estaba `disponible` (de dos registros a la vez, el segundo espera al primero y ya no lo encuentra libre), y el índice único parcial `prestamo_abierto_uk` (`prestamo (equipo_id) where fecha_devolucion is null`), la última barrera en la base. Si salta el índice (23505), se responde igual que en el otro caso.
- **El 409 dice quién se adelantó.** Si el equipo ya tiene un préstamo abierto, la respuesta trae, además del mismo `error`, `conflicto: { prestamoId, persona, registradoPor, creadoEn }`. Si el equipo no está libre por otro motivo (mantenimiento, de baja), no hay préstamo que señalar y `conflicto` no va.
- **`pedir()` deja pasar el cuerpo de un error** en `cuerpo`, y `leerConflicto()` (en `cliente/src/prestamos.ts`) lo comprueba: si falta o viene con otra forma, la pantalla muestra la línea roja de siempre.
- **La ventana «Laptop 09 acaba de salir»** (boceto 08): quién lo registró y hace cuánto (`haceCuanto()`: «hace unos segundos», «hace 3 minutos» o el día y la hora locales), para quién, y tu intento tachado. Se abre **después** de recargar la lista, así que «La lista de equipos disponibles ya está actualizada» es verdad. «Ver préstamo actual» abre el préstamo que ganó; «Elegir otro equipo», la X, Escape o un clic fuera la cierran y dejan escritos el nombre, las fechas y la nota.
- Debajo de la vista previa, el aviso «El equipo se reserva cuando confirmas»: elegir un equipo no lo aparta, solo confirmar.

### Devolver y consultar por estado (Issue #11)
Cierra el ciclo: un préstamo se abre, se devuelve y queda en el historial.

- **Devolver:** `POST /api/prestamos/:id/devolucion` con `{ fechaDevolucion, observaciones? }`. La fecha no puede ser futura (se acepta un día de margen sobre el «hoy» UTC del servidor, por la zona de quien registra) ni anterior a la salida (lo impone la base con `prestamo_devolucion_ck`). Las observaciones («cómo volvió el equipo») son opcionales, de hasta 500 caracteres.
- **Todo o nada, en una sola sentencia:** un `WITH` pone la fecha, quién la registró (`devolucion_registrada_por`) y las observaciones, y deja el equipo `disponible` **solo si seguía `prestado`**: si mientras tanto pasó a mantenimiento, ese estado no se pisa. Dos devoluciones a la vez: una gana (200) y la otra espera el bloqueo de la fila, ya no la encuentra abierta y responde 409. No se escribe auditoría: el plan solo la pide para bajas y eliminaciones, y la fecha y la cuenta ya quedan en el propio préstamo.
- **Estados** (los de `Relevo-db/especificaciones.md`): **vencido** = sin devolución y fecha prevista *anterior* a hoy; **activo** = sin devolución y fecha prevista hoy o después (incluye al que vence hoy, que sigue mostrando «Vence hoy»); **devuelto** = con fecha de devolución.
- **La lista:** `GET /api/prestamos?estado=todos|activos|vencidos|devueltos&q=…&pagina=1&hoy=AAAA-MM-DD`. Responde `{ prestamos, total, pagina, paginas, conteos: { activos, vencidos, devueltos } }`, con 20 por página. Los conteos son de todo el historial (sin filtro ni búsqueda) y rotulan los filtros. Una página que pasa del final devuelve la última; `pagina=0`, `pagina=abc` o un estado desconocido dan 400.
- **«Hoy» lo manda el cliente.** Qué está vencido depende del día, y el servidor (UTC) puede estar en otro día que quien mira. El cliente manda su fecha local en `hoy`; el servidor solo la acepta dentro de un día de margen (si no, 400). Sin `hoy`, usa el suyo.
- **La búsqueda es del servidor** (con páginas, filtrar en el navegador solo vería una). Busca en «tipo número» y en el nombre de la persona sin distinguir mayúsculas ni acentos: la base no trae la extensión `unaccent`, así que se pliega con `translate(lower(…))` en SQL. Los `%`, `_` y `\` que escriba la persona se buscan como texto, no como comodines.
- **En la pantalla:** «Registrar devolución» abre la ventana con la fecha de hoy (entre la salida y hoy) y las observaciones. Si sale bien, se vuelve a la lista con el aviso «Préstamo PR-… devuelto.» (no dice que el equipo quedó disponible: si pasó a mantenimiento, no lo estaría). Si el servidor lo rechaza, el reparto es el de eliminar: un 404 vuelve a la lista, un 409 cierra la ventana, recarga el detalle y deja el aviso en la página, y cualquier otro error se queda en la ventana para reintentar. La lista guarda el filtro, la búsqueda y la página en la dirección (`?estado=vencidos&q=ana&pagina=2`), así que recargar o volver atrás conserva la vista; el buscador espera una pausa corta antes de pedir. Al abrir un préstamo se guarda esa vista en el estado de navegación: «Volver» y las salidas del detalle (devolver o eliminar) regresan a ella, no a «Todos, página 1». Mientras llega una vista nueva, la tabla se atenúa y la paginación se desactiva, y pedir dos veces lo mismo (un doble clic) no escribe dos entradas en el historial.
![Ventana para registrar la devolución de un préstamo](capturas/23-devolver-prestamo.jpg)

- **Un solo mecanismo para los avisos:** `useMarcaDeNavegacion` lee la marca que una pantalla deja en `location.state` (`registrado`, `eliminado`, `devuelto`), la copia a un estado propio y la borra del historial para que no vuelva a salir al recargar.

### Pruebas
`servidor/pruebas/prestamos/validacion.test.ts` (13 pruebas): el nombre normalizado, la ventana de la salida con su margen, el orden de las fechas, fechas que no existen, el equipo, los largos máximos y la corrección (sin nada que corregir, vaciar la nota, sin límite hacia atrás). El id de la URL se prueba una sola vez para todas las rutas, en `servidor/pruebas/validacion.test.ts`.

`servidor/pruebas/prestamos/prestamos.test.ts` (30 pruebas, con la base real): permisos de cada rol, registrar (persona nueva y reutilizada con otras mayúsculas, equipo prestado, en mantenimiento, de baja o inexistente sin dejar rastro, la regla de la última devolución, dos registros a la vez con el mismo nombre nuevo, y **cinco registros a la vez del mismo equipo**: uno 201, cuatro 409 que señalan al ganador, un solo préstamo abierto y ninguna persona de más), consultar (lista, detalle, 404) y corregir (una sola fila de auditoría con antes y después, sin rastro si la fecha no cambia o solo cambia la nota, 400 con fechas al revés, 409 si ya se devolvió, y **varias correcciones a la vez** con la auditoría encadenada) y eliminar (equipo liberado y una sola fila de auditoría con los datos mínimos, 400 sin motivo o con solo espacios o de más de 500, 409 si ya se devolvió, 404, la persona sin uso se borra y con otro préstamo o con cuenta se conserva, **tres eliminaciones a la vez** y **eliminar mientras se registra con la misma persona**, y que el equipo se pueda volver a prestar).

**Issue #11** (`prestamos.test.ts` pasa a 50 pruebas): *devolver* (cierra el préstamo y libera el equipo; observaciones opcionales; 401/403; 400 con fecha futura, anterior a la salida, inválida o ausente; el margen de un día; 409 si ya se devolvió; 404; **dos devoluciones a la vez**; el equipo en mantenimiento no se pisa), *lista* (cada filtro, «vence hoy» frente a «ayer», el «hoy» del cliente con su margen, 400 por parámetros mal escritos, páginas de 20 y página fuera de rango, conteos, búsqueda sin acentos y por equipo, comodines como texto) y el *recorrido completo*: prestar → activos → devolver → devueltos → volver a prestar el mismo equipo. En el cliente (`cliente/pruebas/prestamos.test.ts`): leer y escribir la vista en la dirección (valores mal escritos vuelven al valor por defecto, lo que está por defecto no se escribe, la petición siempre lleva `hoy`) y `leerMarca`.

`servidor/pruebas/prestamos/datos.test.ts` (2 pruebas, con una base falsa): si el paso que borra la persona sin uso falla, el préstamo ya borrado se da por eliminado y el fallo queda en el log; si es la llave foránea (otro registro acaba de usar a la persona), se ignora sin avisar.

`cliente/pruebas/prestamos.test.ts` y `cliente/pruebas/api.test.ts`: `leerConflicto` (acepta el conflicto y rechaza formas raras), `haceCuanto` (segundos, minutos, fecha con hora, y reloj atrasado) que `pedir()` deje pasar el cuerpo de un error y su código HTTP (`estado`), y `listaVieja` (cuándo un error pide recargar la lista de equipos: un 409, o un 400 con el código `EQUIPO_NO_EXISTE`; el texto solo no basta). Las ventanas se comprobaron en el navegador.

`cliente/pruebas/` (17 pruebas nuevas): la fecha local frente a la UTC, sumar y restar días cruzando meses y años, el estado y su texto en singular y plural, la búsqueda sin acentos, el número del comprobante, la ventana del formulario y la navegación de cada rol.

## 15. Auditoría (`GET /api/auditoria`, Issue #12)

La tabla `auditoria` ya recibía una fila cada vez que alguien hacía algo sensible: eliminar o corregir un préstamo, dar de baja o eliminar un equipo, crear una cuenta. Cada fila se escribe **en la misma sentencia** que la acción, así que no puede haber cambio sin rastro ni rastro sin cambio. Lo que faltaba era poder **leerla**: este Issue añade la lectura, sin tocar cómo se escribe.

| Ruta | Quién | Respuestas |
|---|---|---|
| `GET /api/auditoria` | Solo administrador | 200 · 400 (filtro mal escrito) · 401 · 403 |

- **Qué trae:** `{ registros, total, pagina, paginas }`. Cada registro dice **qué** pasó (`accion`), **a qué registro** (`registroId`, sin llave foránea porque pudo borrarse), **por qué** (`motivo`, obligatorio al eliminar un préstamo o dar de baja un equipo), los **datos mínimos** que se guardaron (`datos`), **cuándo** (`creadoEn`) y **quién** (`usuario: { id, nombre }`). El hash de una contraseña nunca se copia a la auditoría.
- **Orden y páginas:** del más reciente al más antiguo, 20 por página. Una página que no existe devuelve la última, igual que la lista de préstamos.
- **Filtros** (`?accion=`, `?registro=`, `?pagina=`): `accion` es una de `eliminar_prestamo`, `corregir_fecha`, `baja_equipo`, `eliminar_equipo`, `crear_cuenta`, `aprobar_solicitud`, `rechazar_solicitud`, `cambiar_rol`, `cambiar_estado_cuenta` o `cambiar_revision`; `registro` es el id del registro afectado («¿qué le pasó al equipo 12?», con `accion` para decir a qué tabla se refiere el id). Un valor mal escrito responde 400 con el mensaje.
- **Solo lectura:** no hay forma de editar ni borrar un registro por la API.
- **Pruebas** (`servidor/pruebas/auditoria/auditoria.test.ts`, 8 con la base real): permisos de cada rol; que dar de baja un equipo, eliminarlo y eliminar un préstamo dejen **usuario y fecha** (y que el usuario sea quien lo hizo de verdad, el encargado y no el administrador); los filtros; los 400; y las páginas con 45 filas (20 + 20 + 5, sin repetir, del más reciente al más antiguo, y una página lejana devuelve la última). Como los demás archivos de pruebas corren a la vez y también escriben en la tabla, estas filtran por `registro`.
- **La pantalla** (solo administrador, sección *Auditoría* de la barra lateral): una tabla con *Cuándo* (día y hora **locales** de quien mira), *Quién*, *Qué* (`textoAccion`: «Préstamo eliminado», «Equipo dado de baja»…), *Sobre* y *Motivo*, del más reciente al más antiguo, con filtros por acción y páginas de 20. *Sobre* lo arma `detalleDe` (`cliente/src/auditoria.ts`) según la acción: «PR-0012 · Ana Pérez», «PR-0007 · vence el 5 dic 2026 → 9 dic 2026», «Equipo n.º 07 · serie SN-123» o «ana@relevo.test (encargado)». Los datos se guardaron al momento de la acción y su forma depende de ella, así que `detalleDe` los lee con cuidado: si falta algo, dice solo de qué registro se trata (`PR-0012`, `Equipo #4`) en vez de romper la pantalla. El filtro y la página viven en la pantalla, no en la dirección: es una consulta de revisión, no algo a lo que se vuelva. Cambiar de filtro vuelve a la página 1, y mientras llega una vista nueva la tabla se atenúa y la paginación se desactiva (igual que la lista de préstamos).
- **Pruebas del cliente** (`cliente/pruebas/auditoria.test.ts`, 9, y la navegación por rol, que ahora incluye *Auditoría* solo para el administrador): el texto de cada acción, `detalleDe` para cada acción y con datos que no tienen la forma esperada, `fechaHora` y la petición de una página.

## 16. Cuentas: listar, cambiar rol, activar y desactivar (Issue #43)

Hasta aquí el administrador podía **crear** una cuenta (`POST /api/usuarios`) pero no verlas ni cambiarlas, y una cuenta con rol Usuario no tenía a quién representar en los préstamos. Este Issue añade la gestión de cuentas y esa pieza que faltaba.

| Ruta | Quién | Respuestas |
|---|---|---|
| `GET /api/usuarios` | Solo administrador | 200 · 401 · 403 |
| `POST /api/usuarios` | Solo administrador | 201 · 400 · 401 · 403 · 409 (correo repetido, o nombre de una persona que ya tiene otra cuenta) |
| `PATCH /api/usuarios/:id` | Solo administrador | 200 · 400 · 401 · 403 · 404 · 409 |

- **`GET`**: `{ usuarios }`, con `rol`, `activo`, `debeCambiarPassword`, `ultimoAcceso` y `creadoEn` (instantes en UTC; la pantalla los convierte al mostrarlos). Primero los administradores, luego encargados y usuarios, y por nombre. No hay hash. No se pagina: una organización tiene decenas de cuentas.
- **`PATCH`** recibe `{ rol?, activo? }` (al menos uno). Cambiar algo deja su rastro en `auditoria` **en la misma sentencia**: `cambiar_rol` con `datos: { antes: 'encargado', despues: 'administrador' }` y `cambiar_estado_cuenta` con `datos: { activo: false }`. Un cambio que no cambia nada responde 200 y no deja rastro. Desactivar corta la sesión abierta de esa cuenta (`autenticar` relee la base en cada petición).
- **Reglas de las cuentas:**
  1. Un administrador **no puede quitarse su propio rol ni desactivarse** (409). Lo decide la ruta.
  2. **Nunca puede quedar el sistema sin un administrador activo** (409). Esto no se puede comprobar con un `select` aparte: dos `PATCH` a la vez (uno quita a Ana, otro a Beto) verían cada uno «hay dos» y dejarían cero. Por eso la sentencia empieza con un único `select … for update` que bloquea la cuenta objetivo y **todas** las de administradores activos, en orden de id (siempre el mismo, para que dos sentencias no se bloqueen entre sí). La segunda sentencia espera a la primera y, al seguir, cuenta los administradores que de verdad quedan. La prueba lanza las dos peticiones a la vez varias veces: exactamente una pasa.
- **La persona de una cuenta Usuario.** Los préstamos cuelgan de `persona`, no de `usuario`, y nada creaba la fila de `persona` ligada a una cuenta. Ahora lo hace la misma sentencia que crea la cuenta (`crearUsuario`) y la que cambia el rol a `usuario` (`cambiarCuenta`):
  - Si no hay una persona con ese nombre, se crea con `usuario_id`.
  - Si ya hay una (el nombre es único sin distinguir mayúsculas) **y no tiene cuenta**, se **vincula**: es alguien a quien ya se le prestó un equipo.
  - Si ya tiene **otra** cuenta, **409** y no cambia nada (ni la cuenta, ni el rol, ni el rastro). Dentro de una sola sentencia no hay «si falla, deshaz»; `on conflict … do update … where usuario_id is null` no toca a la persona ajena y la sentencia se aborta a propósito dividiendo entre cero (`ABORTO_A_PROPOSITO`, código `22012`), lo que deshace también la cuenta. Dos cuentas con el mismo nombre creadas a la vez: una gana, la otra recibe 409.
  - Pasar a alguien de Usuario a otro rol no borra su persona (puede tener préstamos); volver a pasarlo a Usuario no la duplica.
- **Cuentas que ya existían: `npm run bd:personas`.** Script de una sola vez (`servidor/src/rellenarPersonas.ts`): crea o vincula la persona de cada cuenta Usuario que no la tiene. Se puede repetir sin efecto y avisa de las que no pudo arreglar (su nombre es de otra cuenta). La semilla (`npm run bd:semilla`) hace lo mismo, pero solo con **su** cuenta Usuario.
- **Las pantallas** (barra del administrador, *Cuentas*): la tabla del boceto 26 (*Persona, Correo, Rol, Último acceso, Estado*), con «Tú» en la propia cuenta en vez de *Editar*. *Nueva cuenta* (boceto 27) abre una ventana con nombre, correo, rol (Encargado, Administrador o Usuario) y contraseña temporal; al crearla, un aviso recuerda entregarla porque la persona la cambiará al entrar. *Editar* cambia el rol y «Cuenta activa». Los avisos de formulario (`problemaDeCuentaNueva`) son solo comodidad: el servidor repite todo. Con un 409 la lista se vuelve a pedir, para no seguir ofreciendo algo que ya no cabe.
- **Pruebas del servidor** (`servidor/pruebas/auth/cuentas.test.ts`, 30, en un **esquema propio**: ver abajo): permisos, forma de la lista, cada cambio con su rastro, 400/404/409, sesión cortada al desactivar, las dos carreras del último administrador (por las rutas y directo a la base), la persona (crear, vincular, 409, carrera) y el script de relleno. La matriz de permisos incluye las rutas nuevas.
- **Por qué un esquema propio** (`servidor/pruebas/esquemaAislado.ts`): «nunca sin administrador» mira toda la tabla, y las demás pruebas, que corren a la vez sobre la misma base, crean y desactivan administradores. El ayudante crea un esquema de PostgreSQL con las mismas tablas (instalando `01-esquema.sql` con otro nombre), una conexión propia, y lo borra al terminar. Sirve para cualquier prueba que toque algo que todos comparten.
- **Pruebas del cliente** (`cliente/pruebas/cuentas.test.ts`): los avisos del formulario, el cuerpo que se envía, qué cambió al editar y `textoUltimoAcceso` («Hoy 08:12», «Ayer 16:40», «12 oct»). E2E: `e2e/pruebas/cuentas.spec.ts` crea una cuenta Usuario, entra con la contraseña temporal, la pasa a Encargado, la desactiva y mira la auditoría.
- **Migración:** `Relevo-db/sql/migraciones/2026-12-15-auditoria-acciones.sql` amplía las acciones que acepta `auditoria` (`cambiar_rol`, `cambiar_estado_cuenta`, etc.) en una base que ya existe. Una base nueva ya las trae.

## 17. Solicitudes del rol Usuario (`/api/solicitudes`, Issue #44)

Hasta aquí el rol **usuario** no podía hacer nada en la API: todas las rutas pedían encargado o administrador. Este Issue le da exactamente lo suyo —pedir un equipo, pedir más tiempo y ver sus cosas— y al encargado y al administrador, la bandeja para responder. Solo servidor y pruebas; las pantallas vienen en el Issue #45.

| Ruta | Quién | Respuestas |
|---|---|---|
| `POST /api/solicitudes` | Solo usuario | 201 · 400 · 401 · 403 · 404 · 409 |
| `GET /api/solicitudes` | Los tres roles (el usuario solo ve las suyas) | 200 · 400 · 401 · 403 (contraseña temporal) |
| `POST /api/solicitudes/:id/aprobar` | Encargado y administrador | 200 · 400 · 401 · 403 · 404 · 409 |
| `POST /api/solicitudes/:id/rechazar` | Encargado y administrador | 200 · 400 · 401 · 403 · 404 · 409 |
| `GET /api/mis-prestamos` | Solo usuario | 200 · 400 · 401 · 403 |
| `GET /api/mis-avisos` | Solo usuario | 200 · 401 · 403 |
| `GET /api/equipos/disponibles` | Cualquier cuenta con sesión | 200 · 401 · 403 (contraseña temporal) |

### Pedir (`POST /api/solicitudes`)

- **La persona sale de la cuenta.** El servidor busca la fila de `persona` cuyo `usuario_id` es el de la sesión; un `personaId` o un nombre en el cuerpo se ignoran. Así nadie puede pedir a nombre de otro. Una cuenta sin persona recibe `409` con el código `SIN_PERSONA` y un mensaje claro.
- **Equipo** (`tipo: "equipo"`, `equipoId`, `fechaDesde`, `fechaHasta`, `motivo`): solo si el equipo está disponible (`409 EQUIPO_NO_DISPONIBLE`; si no existe, `400 EQUIPO_NO_EXISTE`). La fecha inicial puede ser de hoy en adelante (con un día de margen por la zona horaria) y la final debe ser posterior. **Pedir no aparta nada**: el equipo sigue disponible hasta que alguien apruebe.
- **Más tiempo** (`tipo: "mas_tiempo"`, `prestamoId`, `fechaHasta`, `motivo`): solo sobre un préstamo **propio y abierto**, con una fecha nueva posterior al vencimiento actual (`400` si no lo es). El préstamo de otra persona se responde igual que uno que no existe (`404`): no se revela que existe. Uno ya devuelto es `409 PRESTAMO_DEVUELTO`.
- **Sin duplicados.** Los índices únicos de la base impiden dos solicitudes en revisión de la misma persona por el mismo equipo, o dos de más tiempo para el mismo préstamo; la ruta lo responde `409 SOLICITUD_DUPLICADA`.
- Cada tipo es **una sola sentencia** que inserta solo si lo pedido sigue siendo válido: no hay un «revisar y luego insertar» donde otra petición se cuele.

### Responder (aprobar y rechazar)

La regla de oro es la de los préstamos: **una sola sentencia**, con `where estado = 'en_revision'`. Si dos respuestas llegan a la vez, la segunda espera el bloqueo de la fila, la ve ya respondida y no cambia nada: recibe `409 YA_RESPONDIDA`.

- **Rechazar** exige `respuesta` (la razón, hasta 500 caracteres). Deja la fila `rechazar_solicitud` en la auditoría en la misma sentencia.
- **Aprobar un `equipo`** crea el préstamo, todo o nada, con las mismas guardas que `registrarPrestamo`: sale el mayor entre `fechaDesde` y hoy (UTC), vence en `fechaHasta`, la nota es el motivo, `registrado_por` es quien aprueba, y el equipo pasa a «prestado» (si la fecha pedida es futura, queda prestado desde la aprobación). Bloquea primero el equipo y luego la solicitud, igual que eliminar un equipo, para evitar un deadlock. Si no se puede, responde `409` con el motivo **y la solicitud sigue en revisión** (para que el encargado la rechace explicando): `EQUIPO_NO_DISPONIBLE`, `FECHAS_VENCIDAS` (la fecha final ya no es posterior a la salida: violaría `prestamo_fechas_ck`) o `DEVUELTO_DESPUES` (una devolución del equipo es posterior a la salida). Nunca un 500.
- **Aprobar un `mas_tiempo`** mueve `fecha_prevista` del préstamo a la fecha pedida y deja dos filas en la auditoría: `corregir_fecha` (con la fecha de antes y la de después, igual que `corregirPrestamo`) y `aprobar_solicitud`. Bloquea primero el préstamo (como `eliminarPrestamo`) y después la solicitud, y usa el mismo `for update` que `corregirPrestamo`, así una corrección o una devolución simultáneas esperan y la auditoría encadena bien. `409 PRESTAMO_DEVUELTO` si ya se devolvió; `409 FECHA_NO_POSTERIOR` si el vencimiento ya pasó de lo pedido.
- **Dos solicitudes del mismo equipo aprobadas a la vez**, o una aprobación contra un registro manual: pelean por la misma fila del equipo (`update … where estado = 'disponible'`); gana una y la otra recibe `409` sin tocar nada.
- Aprobar devuelve `{ solicitud, prestamoId }` (`prestamoId` es el préstamo que nació, o `null` en más tiempo).

### Lo que ve cada rol

- `GET /api/solicitudes?estado=&pagina=`: 20 por página, primero las que esperan respuesta (la más antigua arriba) y luego las respondidas (la más reciente arriba). Trae `conteos: { enRevision, aprobadas, rechazadas }` de lo que esa cuenta puede ver (el contador de la bandeja del encargado). El usuario solo ve las suyas porque el límite va **en la consulta**, no en lo que mande.
- `GET /api/mis-prestamos?pagina=`: los préstamos de la persona de la cuenta (abiertos primero), con `estado` (`activo`, `vencido`, `devuelto`), `diasDeRetraso` y `conSolicitudPendiente`. Sin datos internos: ni quién lo registró, ni los textos libres que escribe el personal (la nota del préstamo y las observaciones de la devolución). «Hoy» es el de la zona de la tabla `configuracion`, como en los avisos.
- `GET /api/mis-avisos`: los avisos de **sus** préstamos vencidos, con la misma condición que la lista de avisos (uno ya atendido no aparece). Los de mantenimiento son internos.
- `GET /api/equipos/disponibles`: `{ equipos: [{ id, tipo, numero }] }`. Está registrada **antes** de `GET /api/equipos/:id` (si no, «disponibles» se tomaría por un id) y fuera del rol de encargado y administrador. El resto del inventario sigue cerrado al usuario.

Quien no tiene persona recibe listas vacías en las lecturas (no un error): solo pedir exige la persona.

### Pruebas

`servidor/pruebas/solicitudes/` (validación, rutas con la base real, lecturas del usuario y un recorrido completo), `servidor/pruebas/concurrencia/solicitudes.test.ts` (aprobar contra rechazar, aprobar dos veces, dos solicitudes del mismo equipo, aprobar contra un registro manual, y más tiempo contra una devolución y contra una corrección, 6 rondas cada una, más dos peticiones iguales a la vez y pedir contra devolver o eliminar, y aprobar contra eliminar el préstamo o el equipo) y la matriz de permisos (`servidor/pruebas/permisos/matriz.test.ts`), que ahora tiene el mínimo «usuario» y anota las 7 rutas nuevas.

## 18. Revisión diaria programable y ficha del equipo (Issue #46)

La revisión diaria (avisos de vencidos y mantenimientos) ya corría sola, pero su hora estaba escrita en la base y nadie veía cómo le iba. Este Issue añade tres lecturas, una escritura y dos pantallas.

| Ruta | Quién | Respuestas |
|---|---|---|
| `GET /api/configuracion/revision` | Solo administrador | 200 · 401 · 403 |
| `PUT /api/configuracion/revision` | Solo administrador | 200 · 400 · 401 · 403 |
| `GET /api/revision/ejecuciones` | Solo administrador | 200 · 400 · 401 · 403 |
| `GET /api/equipos/:id/prestamos` | Encargado y administrador | 200 · 401 · 403 · 404 |

- **La programación.** `GET` da `{ configuracion: { hora: "06:00", zonaHoraria, actualizadoEn } }`. `PUT` recibe `{ hora, zonaHoraria }`; el reloj (`reloj.ts`) lee la tabla **cada minuto**, así que el cambio rige desde el minuto siguiente sin reiniciar el servidor (una prueba comprueba que `tocaRevisar` cambia de respuesta).
- **Validación de la zona (`revision/validacion.ts`).** La hora es `HH:MM` (00:00 a 23:59). La zona debe ser un nombre `Región/Ciudad` o `UTC` que `Intl` conozca (se guarda con su mayúscula canónica: `america/guatemala` → `America/Guatemala`). Se rechazan los desfases como `+05:00`: `Intl` los acepta, pero PostgreSQL los lee al revés (como POSIX) y la revisión contaría mal el día. Además la sentencia comprueba que el nombre exista en `pg_timezone_names`, porque `revisar` calcula «hoy» con `at time zone`.
- **Auditoría en la misma sentencia.** `cambiar_revision` guarda `{ antes: { hora, zona }, despues: { hora, zona } }`. La sentencia empieza bloqueando la fila (`for update`) para que, si dos administradores guardan a la vez, el «antes» de cada rastro sea el «después» del anterior (la prueba lanza cuatro guardados simultáneos). Guardar lo mismo que ya había no cambia nada ni deja rastro.
- **Ejecuciones.** `GET /api/revision/ejecuciones?pagina=N`: `{ ejecuciones, total, pagina, paginas }`, 10 por página, de la más reciente a la más antigua; una página que no existe devuelve la última y una mal escrita (`0`, `abc`) da 400. Los instantes viajan en UTC. «Ejecutar ahora» reutiliza `POST /api/avisos/revision`.
- **Quién lo ha tenido.** `GET /api/equipos/:id/prestamos` devuelve los préstamos del equipo (los mismos campos que `/api/prestamos`), del más reciente al más antiguo; `404` si el equipo no existe. Es lectura del inventario, así que la ven el encargado y el administrador.
- **Pantalla Revisión diaria** (administrador, boceto 28): a la izquierda, el «registro» de la última corrida línea por línea (`lineasDeEjecucion`: lo que la base guarda es cuándo empezó y terminó y cuánto encontró); a la derecha, la Programación con la **próxima revisión** calculada en la zona de la revisión, no en la del navegador (`textoProximaRevision`); abajo, las ejecuciones anteriores con su resultado (Correcta, Falló, En curso), cuántos avisos nuevos y un detalle («Sin novedades», «1 préstamo vencido · 2 mantenimientos pendientes» o el error). Una hora o zona mal escrita se avisa antes de enviar.
- **Pantalla Ficha del equipo** (boceto 15): se abre desde el nombre del equipo en *Equipos* (administrador, `/equipos/:id`) y desde el enlace *Ficha* de cada tarjeta de *Inventario* (encargado, `/inventario/:id`). Muestra su estado y si el mantenimiento está al día, el préstamo actual («Ana Pérez lo devuelve el 13 de noviembre. Quedan 7 días.») con enlace al préstamo, el próximo mantenimiento con las mismas acciones que el inventario (enviar a mantenimiento, registrar) y «Quién lo ha tenido». Un equipo que no existe dice «Equipo no encontrado». Un 409 al enviar o registrar vuelve a pedir la ficha.
- **Pruebas del servidor** (en un esquema propio, ver sección 16): `pruebas/revision/configuracion-rutas.test.ts` (permisos de las tres rutas, guardar con su rastro, mismo valor sin rastro, 400, el reloj, carrera de cuatro guardados, páginas de ejecuciones) y `pruebas/equipos/prestamos-de-equipo.test.ts` (orden, solo ese equipo, vacío, 404, 401/403). La matriz de permisos incluye las cuatro rutas (con `PUT`).
- **Pruebas del cliente:** `revision.test.ts` (avisos de la programación, próxima revisión incluidos el cambio de día por zona y el fin de año, detalle, duración y líneas del registro) y `ficha.test.ts` (iniciales, préstamo actual, mantenimiento, línea de tiempo). E2E: `revision.spec.ts` (ejecutar, hora mal escrita, guardar, auditoría; deja la hora como estaba) y `ficha.spec.ts` (encargado y administrador).

## 19. Pantallas del rol Usuario: consulta (Issue #45)

El rol Usuario deja de ver solo el estado del servidor: entra a su propia barra lateral (color de acento azul, el de sus bocetos 35 a 44) con seis pantallas de **solo lectura**. Leen las rutas de la sección 17 (`GET /api/mis-prestamos`, `/api/mis-avisos` y `/api/equipos/disponibles`); pedir equipos y más tiempo es el siguiente PR (#47).

### Las pantallas

| Dirección | Pantalla (boceto) | Qué muestra |
| --- | --- | --- |
| `/mis-equipos` (su inicio) | Mis equipos (35) y con préstamo vencido (36) | «Hola, {nombre}», una tarjeta por cada equipo que tiene en las manos (vencidos primero) y cuántos hay disponibles. Si alguno ya pasó su fecha, una franja naranja arriba. |
| `/disponibles` | Equipos disponibles (37) | Las etiquetas de los equipos libres, con buscador por nombre («laptop 09») que ignora mayúsculas y tildes. |
| `/mis-prestamos` | Mis préstamos (41) | Tabla de sus préstamos con los filtros Todos / Activos / Devueltos (con su cantidad). El filtro vive en la dirección (`?estado=devueltos`). |
| `/mis-prestamos/:id` | Mi préstamo (42) | El comprobante, cómo devolverlo y la nota «Tú no registras la devolución. Solo el encargado puede hacerlo.» |
| `/mis-avisos` | Mis avisos (44) | Sus préstamos vencidos, con un enlace al préstamo. El número junto a «Avisos» en la barra sale de los mismos datos. |

(Lo que el boceto llama «Mis equipos con préstamo vencido» no es otra pantalla: es la misma con un equipo vencido.)

### Decisiones

- **Las rutas de otros roles no existen para el usuario.** `SECCIONES.usuario` (en `cliente/src/navegacion.ts`) es la lista de lo que puede abrir: escribir `/prestamos` o `/inventario` lo devuelve a `/mis-equipos`, y al revés, el encargado y el administrador no entran a `/mis-equipos`. Esto solo oculta: quien decide es el servidor, que responde `403` al usuario en `/api/prestamos`, `/api/equipos`, `/api/avisos` y `/api/auditoria` (lo comprueba el e2e).
- **Los avisos del usuario son otros datos.** El personal recibe `/api/avisos` (todos, con la revisión y los mantenimientos); el usuario, `/api/mis-avisos` (solo los suyos). Cada rol tiene su proveedor (`ProveedorAvisos` y `ProveedorMisAvisos`, en `AvisosContexto.tsx`) y la barra lateral lee el total del que exista (`useTotalDeAvisos`).
- **Se pide todo el historial.** `/api/mis-prestamos` pagina de 20 en 20, pero una persona tiene pocos préstamos y los filtros y los números de las pastillas necesitan el conjunto. `useMisPrestamos` pide las páginas una tras otra (con un tope de 25) y las junta. «Mi préstamo» busca el id dentro de esa lista: el servidor solo entrega los de la cuenta, así que el de otra persona sale como «No encontramos ese préstamo entre los tuyos».
- **El estado se calcula con la fecha de quien mira**, como en el resto de la aplicación (`estadoDe` con `hoyLocal`); el `estado` que trae el servidor no se usa para pintar. Las fechas siguen siendo de día («AAAA-MM-DD») y se convierten solo al mostrarlas (`fechaCorta`, `fechaLarga`).
- **El nombre de quien entregó el equipo no se muestra**: el servidor no lo entrega al usuario (es un dato interno), así que el comprobante dice «El encargado».
- **Sitios de enganche para el PR #47.** «Solicitar equipo» (en Mis equipos y en cada tarjeta de Disponibles) y «Pedir más tiempo» (en Mis equipos y en Mi préstamo) no se dibujan todavía: sus pantallas no existen. Todos dependen de `SOLICITUDES_LISTAS` en `cliente/src/enlacesSolicitudes.ts` (`false` hoy), que también guarda las direcciones. Quien agregue esas pantallas pone la bandera en `true`, añade sus rutas a `navegacion.ts` y a `CONTENIDO` (`App.tsx`), y «Mis solicitudes» a la barra.
- **La persona de la cuenta.** Las pantallas solo muestran préstamos si la cuenta tiene su fila en `persona` (`persona.usuario_id`); sin ella, las listas salen vacías (ver sección 17). La crea la gestión de cuentas al crear una cuenta Usuario o cambiarle el rol (sección 16; las cuentas anteriores se arreglan con `npm run bd:personas`). Las pruebas e2e la vinculan por SQL (`vincularPersonaDelUsuario`, en `e2e/pruebas/ayudas.ts`).

### Pruebas

- `cliente/pruebas/misPrestamos.test.ts`: la lógica pura (qué tiene en las manos, vencidos con la fecha de quien mira, filtros, conteos, unir páginas, buscar el préstamo por id, búsqueda de disponibles sin tildes, textos de los avisos) y `fechaLarga`; `cliente/pruebas/navegacion.test.ts`, con las secciones del usuario.
- `e2e/pruebas/usuario.spec.ts`: el recorrido de las seis pantallas con datos reales (un equipo activo, uno vencido, uno devuelto, uno libre y uno de otra persona que no debe aparecer), que el usuario no abre las rutas de otros roles (ni la interfaz ni el servidor lo dejan) y viceversa, y el error de carga con «Reintentar».

## 18. Pantallas de solicitudes: pedir y atender (Issue #47)

Cierra el ciclo de la sección 16: el usuario **pide** un equipo o más tiempo y el encargado **responde**. Son cinco pantallas que usan `POST` y `GET /api/solicitudes`, `POST /api/solicitudes/:id/aprobar` y `/rechazar`; no se tocó nada del servidor. `SOLICITUDES_LISTAS` (`cliente/src/enlacesSolicitudes.ts`) pasa a `true`: desde ahora «Solicitar equipo» y «Pedir más tiempo» se dibujan en las pantallas de la sección 17.

### Las pantallas

| Dirección | Rol | Pantalla (boceto) | Qué hace |
| --- | --- | --- | --- |
| `/disponibles/solicitar` (`?equipo=ID`) | Usuario | Solicitar equipo (38) | Elegir un equipo libre (llega elegido desde su tarjeta), «Lo necesito desde», «Hasta» y «Para qué lo necesitas». Envía `POST /api/solicitudes`. |
| `/mis-solicitudes/enviada` | Usuario | Solicitud enviada (39) | Confirma lo pedido y recuerda que **todavía no está reservado**. Sirve también para «más tiempo». |
| `/mis-solicitudes` | Usuario | Mis solicitudes (40) | Lo que pidió y en qué quedó, con los filtros Todas / En revisión / Aprobadas / Rechazadas (con su cantidad) y páginas. Filtro y página viven en la dirección. Muestra quién respondió y la razón de un rechazo. |
| `/mis-prestamos/:id/mas-tiempo` | Usuario | Pedir más tiempo (43) | Una ventana sobre «Mi préstamo»: nueva fecha de devolución y motivo. Se puede abrir, recargar y volver atrás porque tiene dirección. |
| `/solicitudes` | Encargado | Atender solicitudes (45) | La bandeja: lo que espera respuesta (por defecto), aprobadas, rechazadas o todas. **Aprobar** y **Rechazar**. |

En la barra, «Mis solicitudes» (entre Disponibles y Mis préstamos) es del usuario y «Solicitudes» es del encargado, con el **número de solicitudes en revisión** al lado, como el de Avisos (`SolicitudesContexto.tsx`: se pide una vez para toda la sesión, se refresca al cambiar de pantalla y cada cinco minutos, y la bandeja lo actualiza al instante cuando se responde una).

### Qué pasa al responder

- **Aprobar un equipo CREA el préstamo** (lo hace el servidor en una sola sentencia). La bandeja confirma («Aprobaste Laptop 07 para Ana Pérez: ya es un préstamo») y enlaza al préstamo creado. **Aprobar más tiempo** mueve el vencimiento del préstamo, y también enlaza a él.
- **Si el servidor responde 409** (el equipo ya no está disponible, las fechas pedidas ya pasaron, el préstamo ya se devolvió…), la tarjeta muestra el motivo tal como lo manda el servidor y dice que la solicitud **sigue en revisión: se puede rechazar explicando**. Una solicitud en revisión no aparta el equipo, así que esto pasa cuando alguien más se lo llevó mientras tanto.
- **Si otra persona ya la respondió** (409 `YA_RESPONDIDA`) o dejó de existir (404), el aviso sale arriba de la lista y la lista y el contador se vuelven a leer.
- **Rechazar exige una razón** (el servidor responde 400 sin ella): se pide en una ventana, y la persona que pidió la lee en «Mis solicitudes».

### Decisiones

- **Quien decide es el servidor.** El encargado no ve «Mis solicitudes» ni el usuario «Solicitudes» (sus direcciones los devuelven al inicio), pero lo que de verdad los frena es el `403` de las rutas; la validación del formulario (`problemaDeSolicitudEquipo`, `problemaDeMasTiempo`) solo evita viajes inútiles y repite los textos del servidor.
- **«Pedir más tiempo» se ofrece solo sobre un préstamo propio, abierto y sin otra petición esperando** (`conSolicitudPendiente`). Si se escribe la dirección de otro, se vuelve al préstamo, que explica por qué. El campo de fecha ya no deja elegir una que no sea posterior al vencimiento.
- **«Solicitud enviada» se ve una sola vez.** La confirmación viaja en el estado de navegación (`useMarcaDeNavegacion`): al recargar ya no hay qué confirmar y se vuelve a la lista.
- **Las fechas de día no se convierten**: `AAAA-MM-DD` viaja tal cual y se escribe con `fechaCorta`/`fechaLarga`; «hoy» es el del navegador (`hoyLocal`) y el servidor acepta un día de margen.
- **Límite conocido:** la solicitud de un equipo aprobada no guarda el préstamo que nació de ella (`solicitud.prestamo_id` solo se llena en «más tiempo»). La bandeja lo enlaza justo al aprobar (el servidor devuelve `prestamoId`), pero en «Mis solicitudes» una solicitud de equipo aprobada lleva a la lista de préstamos, no a uno en concreto.
- **Los avisos al usuario sobre sus solicitudes** no son avisos de «Mis avisos» (esos son de préstamos vencidos): la respuesta se lee en «Mis solicitudes».

### Pruebas

- `cliente/pruebas/solicitudes.test.ts`: la lógica pura (vista de la lista desde la dirección, textos de fechas y de cada estado, validación previa de los dos formularios, la marca de «Solicitud enviada», cómo se clasifica un error al responder). `cliente/pruebas/navegacion.test.ts`: las secciones nuevas.
- `e2e/pruebas/solicitudes.spec.ts`: el recorrido completo (el usuario pide un equipo desde «Disponibles», el encargado lo aprueba y aparece como préstamo en las dos cuentas), rechazar con razón obligatoria, **el 409 provocado** (el equipo se presta a mano mientras la solicitud espera, aprobar avisa y se rechaza con una explicación), otra persona que se adelanta, pedir y aprobar más tiempo, los permisos por rol (interfaz y servidor) y el error de carga con «Reintentar».
