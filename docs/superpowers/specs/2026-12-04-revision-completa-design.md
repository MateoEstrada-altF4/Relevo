# Revisión diaria completa (Issue #15)

## Para qué
El #14 creó la revisión diaria y la pantalla de Avisos, pero dejó dos cosas a medias:
- Un aviso **nunca se marca como resuelto**. La lista ya esconde los atendidos (con una comprobación
  en la consulta), pero en la base siguen abiertos para siempre.
- Si una revisión **falla**, la pantalla solo dice «fallida». Nadie ve por qué, y el encargado puede
  creer que «0 avisos» significa «nada vencido» cuando en realidad la revisión no corrió.

Este Issue cierra las dos y atiende tres ideas que Jorge dejó en el PR del #14.
Mateo eligió quién se entera de una falla (administrador **y** encargado, cada uno con lo suyo). El
resto son decisiones mías que se pueden cambiar.

## Metas
- **Resolver avisos** al devolver un préstamo y al registrar un mantenimiento: `resuelto_en` queda
  con la fecha, y en el de mantenimiento `mantenimiento_id` dice cuál lo resolvió.
- **Que se vea cuando una revisión falla**: una franja arriba de Avisos. El administrador ve el error
  completo y el botón «Revisar ahora»; el encargado ve un texto simple, sin detalles técnicos.
- **Reintento al día siguiente**, comprobado de punta a punta: una corrida fallida no avisó nada, y
  la del día siguiente encuentra y avisa todo lo que quedó pendiente.
- Las **3 ideas de Jorge**: (1) una corrida manual antes de la hora no frena la programada; (2) una
  corrida «en curso» muy vieja pasa a «fallida»; (3) las pruebas del servidor borran lo que crean.
- Mostrar la hora de la última revisión **en la zona configurada** (Guatemala), como decía el diseño
  del #14 (hoy usa la del navegador).

## No metas
- Que dar de baja un equipo o corregir la fecha de un préstamo resuelva avisos: esos avisos quedan
  abiertos pero **escondidos** por la comprobación de la lista, que se conserva. Eliminar un
  préstamo ya los borra solo (`ON DELETE CASCADE`).
- Una marca «!» junto a «Avisos» en la barra lateral: más interfaz para un caso poco frecuente; se
  agrega después sin rehacer nada.
- Reintentos el mismo día (el Issue dice «al día siguiente»), correos o mensajes (descartados).
- Pruebas de permisos y concurrencia (#16) y datos de demostración (#17).

## Enfoques considerados
**Dónde se resuelve un aviso:**
1. **En la misma sentencia SQL que ya devuelve o registra** (elegido). Todo o nada: no hay un
   instante en que el préstamo está devuelto pero su aviso sigue abierto, ni un segundo paso que
   pueda fallar solo.
2. Un paso aparte después de la acción. Descartado: si el segundo paso falla, queda inconsistente.
3. Que la revisión del día siguiente cierre los que ya no aplican. Descartado: el aviso seguiría
   abierto hasta mañana.

**Cómo se trata una corrida «en curso» vieja:**
1. **El reloj la cierra como «fallida»** al pasar 10 minutos (elegido): el dato queda real en la base
   y la pantalla lo muestra sin lógica especial.
2. Calcularlo solo al mostrar la lista. Descartado: la base seguiría diciendo «en curso».

## Servidor
### Resolver al devolver y al mantener
- `devolverPrestamo` (`servidor/src/prestamos/datos.ts`): en la sentencia que cierra el préstamo se
  añade un `update` de los avisos `prestamo_vencido` abiertos de ese préstamo
  (`resuelto_en = now()`).
- `registrarMantenimiento` (`servidor/src/equipos/datos.ts`): en su sentencia se añade el `update`
  de los avisos `mantenimiento_pendiente` abiertos de ese equipo (`resuelto_en = now()`,
  `mantenimiento_id` = el mantenimiento nuevo). **Solo cuando el mantenimiento mueve el calendario**
  del equipo (el equipo no tenía mantenimiento anterior, o la fecha anotada no es anterior al
  último). Si se anota tarde algo viejo, las fechas del equipo no se mueven y el problema sigue
  siendo real: resolver el aviso lo escondería para siempre (la clave única impide crear otro con
  la misma fecha).
- Un equipo **prestado** no admite registrar mantenimiento (ya es así), así que su aviso se resuelve
  después de devolverlo y mantenerlo.
- La comprobación de la lista (`listarAvisos`) **se queda**: es la red de seguridad para los casos
  que no resuelven (baja, fecha corregida).

### Ver la falla
- `GET /api/avisos` → `ultimaRevision` gana `error: string | null`. **Solo el administrador recibe
  el texto del error**; para el encargado viaja `null` (el mensaje de la base puede traer nombres de
  tablas o de restricciones). La respuesta gana también `zonaHoraria` (la de `configuracion`).
- El reloj, al empezar cada vuelta, cierra como `fallida` toda corrida `en_curso` con más de
  **10 minutos** (`error`: «La revisión no terminó (se interrumpió)»). Una corrida de 5 minutos no
  se toca.

### Corrida manual antes de la hora (idea 1)
`debeRevisar` solo cuenta como «ya revisó hoy» una corrida del mismo día local **y que empezó a la
hora configurada o después**. Una corrida manual a las 05:30 ya no frena la de las 06:00; una manual
a las 07:00 sí cuenta (revisa lo mismo).

## Cliente
- **Franja de falla** arriba de Avisos, cuando la última revisión es `fallida`:
  - Administrador: franja roja con el mensaje de error y «Pulsa Revisar ahora para reintentar.»
  - Encargado: franja amarilla: «La última revisión falló, así que esta lista puede estar
    incompleta. Avisa al administrador.» (sin texto técnico, sin botón).
  - Desaparece sola cuando una revisión termina bien. El lector de pantalla la anuncia
    (`role="alert"` en la roja, `role="status"` en la amarilla).
- «Última revisión: …» se formatea con la `zonaHoraria` que manda el servidor.

## Pruebas
- **Servidor**: devolver resuelve el aviso del préstamo (`resuelto_en` con valor) y no toca el de
  otro; registrar un mantenimiento resuelve el del equipo y guarda `mantenimiento_id`; anotar uno
  viejo (anterior al último) **no** resuelve; devolver dos veces no cambia la fecha de resolución;
  la lista sigue escondiendo lo que no resuelve (baja, fecha corregida). El **error solo llega al
  administrador**. Una corrida `en_curso` de hace una hora pasa a `fallida` con su mensaje y una de
  hace un minuto no. `debeRevisar`: una corrida de las 05:30 no cuenta antes de las 06:00, una de
  las 06:00:10 sí. **Reintento**: tras una corrida que falló (sin avisos), la siguiente avisa todo.
- **Pruebas que limpian** (idea 3): al terminar, borran los avisos y las corridas que crearon sus
  ejecuciones, **salvo** los avisos de filas de otros archivos de prueba (otros archivos corren a la
  vez y pueden estar usándolos), que solo se borran con su propio préstamo o equipo.
- **Cliente**: el texto de la franja por rol y la hora en la zona configurada (lógica pura).
- **e2e**: devolver un préstamo con aviso hace desaparecer el aviso (ya existe) y ahora además
  queda resuelto; la franja de falla se ve con el texto de cada rol (se simula la respuesta de
  `GET /api/avisos` con una corrida fallida, porque provocar una falla real exigiría romper la base).

## Decisiones mías que puedes cambiar
- 10 minutos para dar por fallida una corrida «en curso».
- Resolver con mantenimiento **solo** si mueve el calendario del equipo.
- Una corrida manual de antes de la hora no cuenta como la del día.
- El error completo solo para el administrador.
- Dar de baja o corregir una fecha **no** resuelve el aviso (queda escondido).
- Las pruebas no borran avisos de filas ajenas a ellas.

## Lo que queda al constructor
Los textos exactos de las franjas, el color y el ícono, cómo se formatea la fecha con la zona
(`Intl.DateTimeFormat` con `timeZone`), y cómo se detectan en la limpieza de las pruebas las filas
de otros archivos (los equipos de prueba llevan el prefijo `prueba-` en el número de serie).
