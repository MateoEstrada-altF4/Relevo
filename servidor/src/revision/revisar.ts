import type { ConsultaBd } from '../bd.ts';
import { mensajeDe } from '../errores.ts';

export interface ResultadoRevision {
  ejecucionId: number;
  prestamosVencidos: number;
  mantenimientosPendientes: number;
  avisosCreados: number;
}

// Un aviso por préstamo vencido y por mantenimiento pendiente, en UNA sola sentencia (todo o
// nada). «Hoy» es la fecha en la zona de la tabla configuracion (America/Guatemala por defecto):
// aquí no hay navegador que mande la suya.
//
// - Vencido: préstamo sin devolución cuya fecha prevista ya pasó.
// - Pendiente: equipo disponible o prestado cuyo próximo mantenimiento es de hoy o anterior (uno en
//   mantenimiento ya está en servicio, y uno de baja no cuenta).
//
// `for key share` bloquea esas filas mientras dura la sentencia: si alguien elimina un préstamo (o
// un equipo) justo mientras corre la revisión, su borrado espera a que ella termine, o ya terminó y
// la fila ni se ve. Sin eso, el aviso apuntaría a una fila borrada, la llave foránea lo rechazaría
// y toda la corrida quedaría fallida por un solo préstamo.
//
// `on conflict do nothing` SIN objetivo cubre los dos índices únicos parciales de `aviso`
// (préstamo + fecha y equipo + fecha): repetir la revisión, o dos a la vez, no duplica nada.
const BUSCAR_Y_AVISAR = `
  with hoy as (
    select (now() at time zone zona_horaria)::date as dia from configuracion
  ),
  vencidos as (
    select p.id, p.fecha_prevista as fecha
      from prestamo p, hoy
     where p.fecha_devolucion is null and p.fecha_prevista < hoy.dia
       for key share of p
  ),
  pendientes as (
    select e.id, e.proximo_mantenimiento as fecha
      from equipo e, hoy
     where e.estado in ('disponible', 'prestado') and e.proximo_mantenimiento <= hoy.dia
       for key share of e
  ),
  avisos_de_prestamos as (
    insert into aviso (tipo, prestamo_id, fecha_referencia, ejecucion_id)
    select 'prestamo_vencido', id, fecha, $1::int from vencidos
    on conflict do nothing
    returning id
  ),
  avisos_de_equipos as (
    insert into aviso (tipo, equipo_id, fecha_referencia, ejecucion_id)
    select 'mantenimiento_pendiente', id, fecha, $1::int from pendientes
    on conflict do nothing
    returning id
  )
  select (select count(*) from vencidos)::int as prestamos_vencidos,
         (select count(*) from pendientes)::int as mantenimientos_pendientes,
         ((select count(*) from avisos_de_prestamos)
          + (select count(*) from avisos_de_equipos))::int as avisos_creados`;

// Una corrida completa de la revisión diaria. Queda anotada en ejecucion_revision: empieza
// «en_curso» (los avisos la necesitan, apuntan a la corrida que los creó) y termina «correcta» con
// sus conteos, o «fallida» con el mensaje del error. Si falla, el error se vuelve a lanzar para
// que quien la llamó se entere; la siguiente corrida vuelve a buscar todo lo vencido.
export async function revisar(bd: ConsultaBd): Promise<ResultadoRevision> {
  const { rows } = await bd.query<{ id: number }>(
    `insert into ejecucion_revision (estado) values ('en_curso') returning id`,
  );
  const ejecucionId = rows[0].id;
  try {
    const { rows: conteos } = await bd.query<{
      prestamos_vencidos: number;
      mantenimientos_pendientes: number;
      avisos_creados: number;
    }>(BUSCAR_Y_AVISAR, [ejecucionId]);
    const { prestamos_vencidos, mantenimientos_pendientes, avisos_creados } = conteos[0];
    await bd.query(
      `update ejecucion_revision
          set estado = 'correcta', finalizado_en = now(), error = null, prestamos_vencidos = $2,
              mantenimientos_pendientes = $3, avisos_creados = $4
        where id = $1`,
      [ejecucionId, prestamos_vencidos, mantenimientos_pendientes, avisos_creados],
    );
    return {
      ejecucionId,
      prestamosVencidos: prestamos_vencidos,
      mantenimientosPendientes: mantenimientos_pendientes,
      avisosCreados: avisos_creados,
    };
  } catch (error) {
    try {
      // La base exige un mensaje no vacío en una corrida fallida.
      await bd.query(
        `update ejecucion_revision
            set estado = 'fallida', finalizado_en = now(), error = $2
          where id = $1`,
        [ejecucionId, mensajeDe(error) || 'Error desconocido'],
      );
    } catch {
      // Si la base está caída tampoco se puede anotar el fallo; lo que importa es el error de arriba.
    }
    throw error;
  }
}
