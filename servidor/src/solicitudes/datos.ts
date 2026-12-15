import type { ConsultaBd } from '../bd.ts';
import { codigoDe, VIOLACION_CHECK, VIOLACION_UNICA } from '../errores.ts';
import { EstadoEquipo } from '../equipos/modelo.ts';
import { TAMANO_PAGINA } from './modelo.ts';
import type { EstadoSolicitud, TipoSolicitud } from './modelo.ts';
import type { ConsultaSolicitudes, DatosSolicitudNueva } from './validacion.ts';

export interface Solicitud {
  id: number;
  tipo: TipoSolicitud;
  estado: EstadoSolicitud;
  persona: { id: number; nombre: string };
  // El equipo pedido, o el del préstamo que se quiere alargar.
  equipo: { id: number; tipo: string; numero: number };
  // Solo en «mas_tiempo»: el préstamo y su vencimiento de ahora.
  prestamo: { id: number; fechaPrevista: string } | null;
  // Las fechas de una solicitud son DATE: viajan como "AAAA-MM-DD", sin hora ni zona.
  fechaDesde: string | null;
  fechaHasta: string;
  motivo: string;
  respuesta: string | null;
  respondidaPor: string | null;
  respondidaEn: Date | null;
  creadoEn: Date;
}

// Fila tal como sale de PostgreSQL.
interface FilaSolicitud {
  id: number;
  tipo: TipoSolicitud;
  estado: EstadoSolicitud;
  persona_id: number;
  persona: string;
  equipo_id: number;
  equipo_tipo: string;
  equipo_numero: number;
  prestamo_id: number | null;
  prestamo_prevista: string | null;
  fecha_desde: string | null;
  fecha_hasta: string;
  motivo: string;
  respuesta: string | null;
  respondida_por: string | null;
  respondida_en: Date | null;
  creado_en: Date;
  // Solo al aprobar una solicitud de equipo: el préstamo que esa misma sentencia creó.
  prestamo_creado_id?: number | null;
}

// De dónde salen las solicitudes (con quien la pidió, su equipo y quien la respondió). `origen` es
// la tabla o, al crear y al responder, las filas que devuelve la propia sentencia: así la respuesta
// sale de la MISMA sentencia que escribió, sin una lectura aparte en la que otra petición pueda
// colarse. El equipo de un «mas_tiempo» es el de su préstamo.
const desdeSolicitud = (origen: string) => `
    from ${origen} s
    join persona pe on pe.id = s.persona_id
    left join prestamo p on p.id = s.prestamo_id
    join equipo e on e.id = coalesce(s.equipo_id, p.equipo_id)
    join tipo_equipo t on t.id = e.tipo_equipo_id
    left join usuario u on u.id = s.respondida_por`;

const DESDE_SOLICITUD = desdeSolicitud('solicitud');

// Los DATE se piden como texto (::text): convertidos a Date de JavaScript, la zona horaria podría
// correr la fecha un día. `prevista` es el vencimiento del préstamo: al aprobar un «mas_tiempo»
// la sentencia lo mueve, pero su propia foto del préstamo todavía trae el de antes, así que ahí se
// da la fecha nueva (la que se pidió).
const selectSolicitud = (
  origen: string,
  { prevista = 'p.fecha_prevista', extra = '' }: { prevista?: string; extra?: string } = {},
) => `
  select s.id, s.tipo, s.estado, pe.id as persona_id, pe.nombre as persona,
         e.id as equipo_id, t.nombre as equipo_tipo, e.numero as equipo_numero,
         s.prestamo_id, (${prevista})::text as prestamo_prevista,
         s.fecha_desde::text as fecha_desde, s.fecha_hasta::text as fecha_hasta,
         s.motivo, s.respuesta, u.nombre as respondida_por, s.respondida_en, s.creado_en${extra}
  ${desdeSolicitud(origen)}`;

function aSolicitud(fila: FilaSolicitud): Solicitud {
  return {
    id: fila.id,
    tipo: fila.tipo,
    estado: fila.estado,
    persona: { id: fila.persona_id, nombre: fila.persona },
    equipo: { id: fila.equipo_id, tipo: fila.equipo_tipo, numero: fila.equipo_numero },
    prestamo:
      fila.prestamo_id === null
        ? null
        : { id: fila.prestamo_id, fechaPrevista: fila.prestamo_prevista as string },
    fechaDesde: fila.fecha_desde,
    fechaHasta: fila.fecha_hasta,
    motivo: fila.motivo,
    respuesta: fila.respuesta,
    respondidaPor: fila.respondida_por,
    respondidaEn: fila.respondida_en,
    creadoEn: fila.creado_en,
  };
}

export interface PaginaSolicitudes {
  solicitudes: Solicitud[];
  // Cuántas cumplen el filtro (todas las páginas), y la página que se devuelve de las `paginas`
  // que hay (siempre al menos 1).
  total: number;
  pagina: number;
  paginas: number;
  // Cuántas hay de cada estado entre las que esta persona puede ver, sin filtro: rotulan los
  // filtros y dan el contador de «en revisión» del encargado.
  conteos: { enRevision: number; aprobadas: number; rechazadas: number };
}

// Las solicitudes, por páginas. Con `usuarioId` solo las de la persona de esa cuenta (quien no tiene
// persona no ve ninguna); sin él, todas (encargado y administrador). Primero las que esperan
// respuesta, de la más antigua a la más reciente (la que lleva más tiempo esperando va arriba);
// luego las respondidas, de la más reciente a la más antigua.
export async function listarSolicitudes(
  bd: ConsultaBd,
  consulta: ConsultaSolicitudes,
  usuarioId: number | null,
): Promise<PaginaSolicitudes> {
  const condiciones: string[] = [];
  const valores: unknown[] = [];
  const parametro = (valor: unknown) => `$${valores.push(valor)}`;
  if (usuarioId !== null) condiciones.push(`pe.usuario_id = ${parametro(usuarioId)}`);
  const alcance = condiciones.length > 0 ? `where ${condiciones.join(' and ')}` : '';
  const alcanceValores = [...valores];
  if (consulta.estado !== undefined) condiciones.push(`s.estado = ${parametro(consulta.estado)}`);
  const donde = condiciones.length > 0 ? `where ${condiciones.join(' and ')}` : '';

  const { rows: cuenta } = await bd.query<{ n: number }>(
    `select count(*)::int as n${DESDE_SOLICITUD} ${donde}`,
    valores,
  );
  const total = cuenta[0].n;
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const pagina = Math.min(consulta.pagina, paginas);

  const { rows } = await bd.query<FilaSolicitud>(
    `${selectSolicitud('solicitud')} ${donde}
     order by (s.estado <> 'en_revision'),
              case when s.estado = 'en_revision' then s.creado_en end,
              s.creado_en desc, s.id desc
     limit ${TAMANO_PAGINA} offset ${(pagina - 1) * TAMANO_PAGINA}`,
    valores,
  );

  const { rows: conteos } = await bd.query<{
    en_revision: number;
    aprobadas: number;
    rechazadas: number;
  }>(
    `select count(*) filter (where s.estado = 'en_revision')::int as en_revision,
            count(*) filter (where s.estado = 'aprobada')::int as aprobadas,
            count(*) filter (where s.estado = 'rechazada')::int as rechazadas
       ${DESDE_SOLICITUD} ${alcance}`,
    alcanceValores,
  );
  return {
    solicitudes: rows.map(aSolicitud),
    total,
    pagina,
    paginas,
    conteos: {
      enRevision: conteos[0].en_revision,
      aprobadas: conteos[0].aprobadas,
      rechazadas: conteos[0].rechazadas,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Crear
// ---------------------------------------------------------------------------------------------

export type ResultadoCreacion =
  | { solicitud: Solicitud }
  | { problema: 'sin-persona' | 'equipo-no-existe' | 'equipo-no-disponible' }
  | { problema: 'prestamo-no-existe' | 'prestamo-devuelto' }
  | { problema: 'fecha-no-posterior'; vencimiento: string }
  | { problema: 'duplicada' }
  | { problema: 'fechas' };

// Crea una solicitud de la persona ligada a la cuenta. La persona sale de `persona.usuario_id`,
// nunca del cuerpo: nadie puede pedir a nombre de otro. Cada tipo es UNA sola sentencia que
// inserta solo si lo pedido sigue siendo válido (el equipo, disponible; el préstamo, propio, abierto
// y con una fecha nueva posterior), así que no hay un «revisar y luego insertar» en el que otra
// petición se cuele. Si no insertó nada, `diagnosticarCreacion` averigua por qué. Los índices únicos
// «una solicitud en revisión por persona y equipo» y «por préstamo» son la última barrera contra
// duplicados.
export async function crearSolicitud(
  bd: ConsultaBd,
  usuarioId: number,
  datos: DatosSolicitudNueva,
): Promise<ResultadoCreacion> {
  const { rows: personas } = await bd.query<{ id: number }>(
    `select id from persona where usuario_id = $1`,
    [usuarioId],
  );
  const personaId = personas[0]?.id;
  if (personaId === undefined) return { problema: 'sin-persona' };

  let fila: FilaSolicitud | undefined;
  try {
    if (datos.tipo === 'equipo') {
      const { rows } = await bd.query<FilaSolicitud>(
        `with nueva as (
           insert into solicitud (tipo, persona_id, equipo_id, fecha_desde, fecha_hasta, motivo)
           select 'equipo', $1, e.id, $3::date, $4::date, $5
             from equipo e where e.id = $2 and e.estado = $6
           returning *)
         ${selectSolicitud('nueva')}`,
        [
          personaId,
          datos.equipoId,
          datos.fechaDesde,
          datos.fechaHasta,
          datos.motivo,
          EstadoEquipo.DISPONIBLE,
        ],
      );
      fila = rows[0];
    } else {
      // Solo un préstamo PROPIO y ABIERTO, y una fecha nueva posterior al vencimiento de ahora. El
      // "for share" hace esperar a una devolución que llegue a la vez (la llave foránea sola no
      // choca con ella): si gana la devolución, aquí ya no se ve abierto y no se crea nada.
      const { rows } = await bd.query<FilaSolicitud>(
        `with nueva as (
           insert into solicitud (tipo, persona_id, prestamo_id, fecha_hasta, motivo)
           select 'mas_tiempo', $1, p.id, $3::date, $4
             from prestamo p
            where p.id = $2 and p.persona_id = $1 and p.fecha_devolucion is null
              and p.fecha_prevista < $3::date
              for share of p
           returning *)
         ${selectSolicitud('nueva')}`,
        [personaId, datos.prestamoId, datos.fechaHasta, datos.motivo],
      );
      fila = rows[0];
    }
  } catch (error) {
    // Ya hay una igual esperando respuesta (la persona y el equipo, o el préstamo).
    if (codigoDe(error) === VIOLACION_UNICA) return { problema: 'duplicada' };
    if (codigoDe(error) === VIOLACION_CHECK) return { problema: 'fechas' };
    throw error;
  }
  if (fila) return { solicitud: aSolicitud(fila) };
  return diagnosticarCreacion(bd, personaId, datos);
}

// Si no se creó nada, averigua por qué para responder con el mensaje correcto. Del préstamo de OTRA
// persona se dice lo mismo que de uno que no existe: no se revela que existe.
async function diagnosticarCreacion(
  bd: ConsultaBd,
  personaId: number,
  datos: DatosSolicitudNueva,
): Promise<Exclude<ResultadoCreacion, { solicitud: Solicitud }>> {
  if (datos.tipo === 'equipo') {
    const { rows } = await bd.query<{ estado: string }>(`select estado from equipo where id = $1`, [
      datos.equipoId,
    ]);
    return { problema: rows[0] ? 'equipo-no-disponible' : 'equipo-no-existe' };
  }
  const { rows } = await bd.query<{
    persona_id: number;
    devuelto: boolean;
    vencimiento: string;
  }>(
    `select persona_id, fecha_devolucion is not null as devuelto, fecha_prevista::text as vencimiento
       from prestamo where id = $1`,
    [datos.prestamoId],
  );
  const prestamo = rows[0];
  if (!prestamo || prestamo.persona_id !== personaId) return { problema: 'prestamo-no-existe' };
  if (prestamo.devuelto) return { problema: 'prestamo-devuelto' };
  // Un préstamo propio y abierto cuya fecha nueva no es posterior; o, si lo era, algo cambió en
  // medio (se corrigió su fecha): se avisa con el vencimiento actual.
  return { problema: 'fecha-no-posterior', vencimiento: prestamo.vencimiento };
}

// ---------------------------------------------------------------------------------------------
// Responder
// ---------------------------------------------------------------------------------------------

export type ProblemaRespuesta =
  | 'no-existe'
  | 'ya-respondida'
  | 'equipo-no-disponible'
  | 'fechas-vencidas'
  | 'devuelto-despues'
  | 'prestamo-devuelto'
  | 'fecha-no-posterior'
  | 'cambio';

export type ResultadoRespuesta =
  // `prestamoCreadoId`: el préstamo que nació de aprobar una solicitud de equipo.
  | { solicitud: Solicitud; prestamoCreadoId: number | null }
  | { problema: ProblemaRespuesta; detalle?: string };

// Rechaza una solicitud que sigue en revisión. UNA sola sentencia con `where estado = 'en_revision'`:
// si dos respuestas llegan a la vez, la segunda espera el bloqueo de la fila, la ve ya respondida y
// no cambia nada (409). La fila de auditoría sale de la misma sentencia, así que o quedan las dos
// cosas o ninguna.
export async function rechazarSolicitud(
  bd: ConsultaBd,
  id: number,
  respuesta: string,
  usuarioId: number,
): Promise<ResultadoRespuesta> {
  const { rows } = await bd.query<FilaSolicitud>(
    `with resp as (
       update solicitud
          set estado = 'rechazada', respondida_por = $2::int, respondida_en = now(),
              respuesta = $3::text
        where id = $1 and estado = 'en_revision'
       returning *),
     aud as (
       insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
       select $2::int, 'rechazar_solicitud', id, $3::text,
              jsonb_build_object('tipo', tipo, 'persona_id', persona_id,
                                 'equipo_id', equipo_id, 'prestamo_id', prestamo_id)
         from resp)
     ${selectSolicitud('resp')}`,
    [id, usuarioId, respuesta],
  );
  if (rows[0]) return { solicitud: aSolicitud(rows[0]), prestamoCreadoId: null };
  return { problema: await porQueNoSeRespondio(bd, id) };
}

// Si una respuesta no cambió nada: o la solicitud no existe, o ya se había respondido.
async function porQueNoSeRespondio(
  bd: ConsultaBd,
  id: number,
): Promise<'no-existe' | 'ya-respondida'> {
  const { rows } = await bd.query(`select 1 from solicitud where id = $1`, [id]);
  return rows.length > 0 ? 'ya-respondida' : 'no-existe';
}

// Aprueba una solicitud que sigue en revisión Y ACTÚA sobre el préstamo, todo en UNA sola sentencia:
// o pasa todo o no pasa nada (ConsultaBd no ofrece BEGIN/COMMIT, pero PostgreSQL ejecuta cada
// sentencia, con todas sus partes "with", de forma atómica). `hoy` es la fecha de hoy en UTC.
// Una solicitud que no se puede cumplir ahora NO se aprueba: responde con el motivo y sigue en
// revisión, para que el encargado la rechace explicando.
export async function aprobarSolicitud(
  bd: ConsultaBd,
  id: number,
  respuesta: string | null,
  usuarioId: number,
  hoy: string,
): Promise<ResultadoRespuesta> {
  const { rows: tipos } = await bd.query<{ tipo: TipoSolicitud }>(
    `select tipo from solicitud where id = $1`,
    [id],
  );
  // El tipo de una solicitud no cambia nunca, así que leerlo aparte no abre ninguna carrera.
  if (!tipos[0]) return { problema: 'no-existe' };
  return tipos[0].tipo === 'equipo'
    ? aprobarPedidoDeEquipo(bd, id, respuesta, usuarioId, hoy)
    : aprobarMasTiempo(bd, id, respuesta, usuarioId);
}

// Aprobar «equipo»: crea el préstamo como lo hace `registrarPrestamo` (mismas guardas). Las partes:
//   bloqueo: el equipo, bloqueado ANTES que la solicitud. Eliminar un equipo borra su fila y
//          luego sus solicitudes en cascada: si aquí se bloqueara primero la solicitud, las dos
//          operaciones se esperarían entre sí (deadlock, como con eliminar un préstamo).
//   sol:   la solicitud, solo si sigue en revisión. El "for update" hace esperar a una respuesta
//          que llegue a la vez; cuando la primera termina, la segunda vuelve a mirar, ya no la ve
//          en revisión y no hace nada.
//   eq:    pasa el equipo a "prestado" solo si estaba disponible, si la fecha final es posterior a
//          la salida (lo exige `prestamo_fechas_ck`) y si ninguna devolución suya es posterior a la
//          salida. Dos solicitudes del mismo equipo, o una solicitud y un registro manual, se
//          pelean aquí: el "update" de la segunda espera la fila del equipo, la vuelve a leer
//          "prestado" y no devuelve nada.
//   salida (en sol): si la fecha pedida es futura, el préstamo sale ese día y el equipo queda
//          «prestado» desde la aprobación: una solicitud en revisión no aparta nada, pero una
//          aprobada sí, aunque empiece más adelante (decisión del diseño).
//   pre:   crea el préstamo de esa persona. Sale el mayor entre la fecha pedida y hoy; vence en la
//          fecha final; la nota es el motivo; lo registra quien aprueba.
//   apr:   marca la solicitud aprobada. Cuelga de `eq`: si el equipo no se pudo prestar, no
//          se aprueba nada.
//   aud:   la fila de auditoría.
async function aprobarPedidoDeEquipo(
  bd: ConsultaBd,
  id: number,
  respuesta: string | null,
  usuarioId: number,
  hoy: string,
): Promise<ResultadoRespuesta> {
  let fila: FilaSolicitud | undefined;
  try {
    const { rows } = await bd.query<FilaSolicitud>(
      `with bloqueo as materialized (
         select e.id from equipo e
          where e.id = (select equipo_id from solicitud where id = $1)
            for update of e),
       sol as materialized (
         select s.id, s.equipo_id, s.persona_id, s.fecha_hasta, s.motivo,
                greatest(s.fecha_desde, $2::date) as salida
           from solicitud s
          where s.id = $1 and s.estado = 'en_revision' and s.tipo = 'equipo'
            and exists (select 1 from bloqueo)
            for update of s),
       eq as (
         update equipo e set estado = $5, actualizado_en = now()
           from sol
          where e.id = sol.equipo_id and e.estado = $6
            and sol.fecha_hasta > sol.salida
            and not exists (select 1 from prestamo
                             where equipo_id = e.id and fecha_devolucion > sol.salida)
         returning e.id as equipo_id, sol.id as solicitud_id, sol.persona_id,
                   sol.salida, sol.fecha_hasta, sol.motivo),
       pre as (
         insert into prestamo
           (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista, nota)
         select equipo_id, persona_id, $3::int, salida, fecha_hasta, motivo from eq
         returning id, equipo_id),
       apr as (
         update solicitud s
            set estado = 'aprobada', respondida_por = $3::int, respondida_en = now(),
                respuesta = $4::text
           from eq where s.id = eq.solicitud_id
         returning s.*),
       aud as (
         insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
         select $3::int, 'aprobar_solicitud', apr.id, $4::text,
                jsonb_build_object('tipo', 'equipo', 'persona_id', apr.persona_id,
                                   'equipo_id', apr.equipo_id, 'prestamo_id', pre.id,
                                   'fecha_hasta', apr.fecha_hasta::text)
           from apr join pre on pre.equipo_id = apr.equipo_id)
       ${selectSolicitud('apr', { extra: ', (select id from pre) as prestamo_creado_id' })}`,
      [id, hoy, usuarioId, respuesta, EstadoEquipo.PRESTADO, EstadoEquipo.DISPONIBLE],
    );
    fila = rows[0];
  } catch (error) {
    // «Un equipo, un préstamo abierto» es la última barrera (como en registrarPrestamo), y el
    // CHECK de las fechas, la de las fechas: en ambos casos la sentencia entera se deshizo.
    const codigo = codigoDe(error);
    if (codigo !== VIOLACION_UNICA && codigo !== VIOLACION_CHECK) throw error;
  }
  if (fila) {
    return { solicitud: aSolicitud(fila), prestamoCreadoId: fila.prestamo_creado_id ?? null };
  }
  return { problema: await diagnosticarPedidoDeEquipo(bd, id, hoy) };
}

async function diagnosticarPedidoDeEquipo(
  bd: ConsultaBd,
  id: number,
  hoy: string,
): Promise<ProblemaRespuesta> {
  const { rows } = await bd.query<{
    estado: EstadoSolicitud;
    equipo_estado: EstadoEquipo;
    fechas_ok: boolean;
    devuelto_despues: boolean;
  }>(
    `select s.estado, e.estado as equipo_estado,
            s.fecha_hasta > greatest(s.fecha_desde, $2::date) as fechas_ok,
            exists (select 1 from prestamo
                     where equipo_id = e.id
                       and fecha_devolucion > greatest(s.fecha_desde, $2::date)) as devuelto_despues
       from solicitud s join equipo e on e.id = s.equipo_id
      where s.id = $1`,
    [id, hoy],
  );
  const situacion = rows[0];
  if (!situacion) return 'no-existe';
  if (situacion.estado !== 'en_revision') return 'ya-respondida';
  if (situacion.equipo_estado !== EstadoEquipo.DISPONIBLE) return 'equipo-no-disponible';
  if (!situacion.fechas_ok) return 'fechas-vencidas';
  if (situacion.devuelto_despues) return 'devuelto-despues';
  // Todo estaba en regla al volver a mirar: algo cambió justo en medio. Se pide reintentar.
  return 'cambio';
}

// Aprobar «mas_tiempo»: mueve `fecha_prevista` del préstamo a la fecha pedida, con la fila
// "corregir_fecha" en la auditoría (la misma que deja `corregirPrestamo`, con la fecha de antes y la
// de después). Las partes:
//   bloqueo: el préstamo, solo si sigue abierto, bloqueado ANTES que la solicitud. Eliminar un
//           préstamo bloquea el préstamo y luego borra sus solicitudes en cascada; si aquí se
//           bloqueara primero la solicitud, las dos operaciones se esperarían entre sí (deadlock).
//   sol:    la solicitud, solo si sigue en revisión (con el mismo "for update" de arriba).
//   cambio: el préstamo, solo si sigue ABIERTO y si la fecha pedida sigue siendo posterior a su
//           vencimiento (otra corrección pudo moverlo mientras tanto). Su "for update" es el de
//           `corregirPrestamo`: si llega a la vez una corrección o una devolución, la segunda espera
//           el bloqueo de la fila y lee lo que dejó la primera; así la auditoría encadena bien y un
//           préstamo devuelto no se alarga.
//   apr:    marca la solicitud aprobada; cuelga de `cambio`.
async function aprobarMasTiempo(
  bd: ConsultaBd,
  id: number,
  respuesta: string | null,
  usuarioId: number,
): Promise<ResultadoRespuesta> {
  const { rows } = await bd.query<FilaSolicitud>(
    `with bloqueo as materialized (
       select pr.id from prestamo pr
        where pr.id = (select prestamo_id from solicitud where id = $1)
          and pr.fecha_devolucion is null
          for update of pr),
     sol as materialized (
       select s.id, s.prestamo_id, s.fecha_hasta from solicitud s
        where s.id = $1 and s.estado = 'en_revision' and s.tipo = 'mas_tiempo'
          and exists (select 1 from bloqueo)
          for update of s),
     cambio as (
       update prestamo p
          set fecha_prevista = antes.fecha_hasta, actualizado_en = now()
         from (select pr.id, pr.fecha_prevista, sol.fecha_hasta, sol.id as solicitud_id
                 from prestamo pr join sol on sol.prestamo_id = pr.id
                where pr.fecha_devolucion is null
                  for update of pr) antes
        where p.id = antes.id and p.fecha_devolucion is null
          and antes.fecha_hasta > antes.fecha_prevista
       returning p.id, antes.solicitud_id, antes.fecha_prevista as antes,
                 p.fecha_prevista as despues),
     apr as (
       update solicitud s
          set estado = 'aprobada', respondida_por = $2::int, respondida_en = now(),
              respuesta = $3::text
         from cambio where s.id = cambio.solicitud_id
       returning s.*),
     aud_fecha as (
       insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
       select $2::int, 'corregir_fecha', id, 'Solicitud de más tiempo aprobada',
              jsonb_build_object('solicitud_id', solicitud_id,
                'fecha_prevista',
                jsonb_build_object('antes', antes::text, 'despues', despues::text))
         from cambio),
     aud as (
       insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
       select $2::int, 'aprobar_solicitud', apr.id, $3::text,
              jsonb_build_object('tipo', 'mas_tiempo', 'persona_id', apr.persona_id,
                                 'prestamo_id', apr.prestamo_id,
                                 'fecha_hasta', apr.fecha_hasta::text)
         from apr)
     ${selectSolicitud('apr', { prevista: 's.fecha_hasta' })}`,
    [id, usuarioId, respuesta],
  );
  if (rows[0]) return { solicitud: aSolicitud(rows[0]), prestamoCreadoId: null };
  return { problema: await diagnosticarMasTiempo(bd, id) };
}

async function diagnosticarMasTiempo(bd: ConsultaBd, id: number): Promise<ProblemaRespuesta> {
  const { rows } = await bd.query<{
    estado: EstadoSolicitud;
    devuelto: boolean;
    posterior: boolean;
  }>(
    `select s.estado, p.fecha_devolucion is not null as devuelto,
            s.fecha_hasta > p.fecha_prevista as posterior
       from solicitud s join prestamo p on p.id = s.prestamo_id
      where s.id = $1`,
    [id],
  );
  const situacion = rows[0];
  if (!situacion) return 'no-existe';
  if (situacion.estado !== 'en_revision') return 'ya-respondida';
  if (situacion.devuelto) return 'prestamo-devuelto';
  if (!situacion.posterior) return 'fecha-no-posterior';
  return 'cambio';
}
