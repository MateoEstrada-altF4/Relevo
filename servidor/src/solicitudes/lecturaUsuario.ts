import type { ConsultaBd } from '../bd.ts';
import { EstadoEquipo } from '../equipos/modelo.ts';
import { TAMANO_PAGINA } from './modelo.ts';

// Lo que ve quien tiene una cuenta de usuario: sus préstamos, sus avisos y los equipos que puede
// pedir. Todo se limita en la propia consulta a la persona de la cuenta (`persona.usuario_id`),
// nunca por un id que llegue en la petición, y no trae datos internos (quién registró, números de
// serie, mantenimientos).

export interface MiPrestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  // «activo»: abierto y dentro de su plazo (incluye el que vence hoy); «vencido»: abierto y con la
  // fecha prevista ya pasada; «devuelto». «Hoy» es el de la zona de la tabla configuracion, como en
  // los avisos.
  estado: 'activo' | 'vencido' | 'devuelto';
  // Las fechas de un préstamo son DATE: viajan como "AAAA-MM-DD", sin hora ni zona.
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
  diasDeRetraso: number;
  nota: string | null;
  observacionesDevolucion: string | null;
  // Si ya pidió más tiempo y espera respuesta: la pantalla no ofrece pedirlo otra vez.
  conSolicitudPendiente: boolean;
}

interface FilaMiPrestamo {
  id: number;
  equipo_id: number;
  tipo: string;
  numero: number;
  estado: MiPrestamo['estado'];
  fecha_salida: string;
  fecha_prevista: string;
  fecha_devolucion: string | null;
  dias_de_retraso: number;
  nota: string | null;
  observaciones_devolucion: string | null;
  con_solicitud_pendiente: boolean;
}

export interface PaginaMisPrestamos {
  prestamos: MiPrestamo[];
  total: number;
  pagina: number;
  paginas: number;
  // Cuántos tiene de cada estado en todo su historial.
  conteos: { activos: number; vencidos: number; devueltos: number };
}

const HOY = `select (now() at time zone zona_horaria)::date as dia from configuracion`;

// Los préstamos de la persona de la cuenta: primero los abiertos, del que vence antes al que vence
// después; luego los devueltos, del más reciente al más antiguo.
export async function listarMisPrestamos(
  bd: ConsultaBd,
  usuarioId: number,
  pagina: number,
): Promise<PaginaMisPrestamos> {
  const { rows: cuenta } = await bd.query<{
    total: number;
    activos: number;
    vencidos: number;
    devueltos: number;
  }>(
    `with hoy as (${HOY})
     select count(*)::int as total,
            count(*) filter (where p.fecha_devolucion is null
                               and p.fecha_prevista >= hoy.dia)::int as activos,
            count(*) filter (where p.fecha_devolucion is null
                               and p.fecha_prevista < hoy.dia)::int as vencidos,
            count(*) filter (where p.fecha_devolucion is not null)::int as devueltos
       from prestamo p
       join persona pe on pe.id = p.persona_id
      cross join hoy
      where pe.usuario_id = $1`,
    [usuarioId],
  );
  const total = cuenta[0].total;
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const paginaActual = Math.min(pagina, paginas);

  const { rows } = await bd.query<FilaMiPrestamo>(
    `with hoy as (${HOY})
     select p.id, e.id as equipo_id, t.nombre as tipo, e.numero,
            case when p.fecha_devolucion is not null then 'devuelto'
                 when p.fecha_prevista < hoy.dia then 'vencido'
                 else 'activo' end as estado,
            p.fecha_salida::text as fecha_salida, p.fecha_prevista::text as fecha_prevista,
            p.fecha_devolucion::text as fecha_devolucion,
            case when p.fecha_devolucion is null and p.fecha_prevista < hoy.dia
                 then (hoy.dia - p.fecha_prevista)::int else 0 end as dias_de_retraso,
            p.nota, p.observaciones_devolucion,
            exists (select 1 from solicitud s
                     where s.prestamo_id = p.id and s.estado = 'en_revision')
              as con_solicitud_pendiente
       from prestamo p
       join persona pe on pe.id = p.persona_id
       join equipo e on e.id = p.equipo_id
       join tipo_equipo t on t.id = e.tipo_equipo_id
      cross join hoy
      where pe.usuario_id = $1
      order by (p.fecha_devolucion is not null),
               case when p.fecha_devolucion is null then p.fecha_prevista end,
               p.fecha_devolucion desc, p.id desc
      limit ${TAMANO_PAGINA} offset ${(paginaActual - 1) * TAMANO_PAGINA}`,
    [usuarioId],
  );
  return {
    prestamos: rows.map((fila) => ({
      id: fila.id,
      equipo: { id: fila.equipo_id, tipo: fila.tipo, numero: fila.numero },
      estado: fila.estado,
      fechaSalida: fila.fecha_salida,
      fechaPrevista: fila.fecha_prevista,
      fechaDevolucion: fila.fecha_devolucion,
      diasDeRetraso: fila.dias_de_retraso,
      nota: fila.nota,
      observacionesDevolucion: fila.observaciones_devolucion,
      conSolicitudPendiente: fila.con_solicitud_pendiente,
    })),
    total,
    pagina: paginaActual,
    paginas,
    conteos: {
      activos: cuenta[0].activos,
      vencidos: cuenta[0].vencidos,
      devueltos: cuenta[0].devueltos,
    },
  };
}

export interface MiAviso {
  id: number;
  // La fecha prevista que venció, como «AAAA-MM-DD», y cuántos días lleva vencido.
  fechaReferencia: string;
  diasDeRetraso: number;
  equipo: { id: number; tipo: string; numero: number };
  prestamoId: number;
}

interface FilaMiAviso {
  id: number;
  fecha_referencia: string;
  dias_de_retraso: number;
  equipo_id: number;
  tipo: string;
  numero: number;
  prestamo_id: number;
}

// Los avisos de préstamo vencido de la persona de la cuenta, del más atrasado al menos. La
// condición es la de `listarAvisos`: un aviso que ya no es verdad (se devolvió el equipo, se
// corrigió o alargó la fecha) no aparece. Los avisos de mantenimiento son internos y no se muestran.
export async function listarMisAvisos(bd: ConsultaBd, usuarioId: number): Promise<MiAviso[]> {
  const { rows } = await bd.query<FilaMiAviso>(
    `with hoy as (${HOY})
     select a.id, a.fecha_referencia::text as fecha_referencia,
            (hoy.dia - a.fecha_referencia)::int as dias_de_retraso,
            e.id as equipo_id, t.nombre as tipo, e.numero, p.id as prestamo_id
       from aviso a
      cross join hoy
       join prestamo p on p.id = a.prestamo_id
       join persona pe on pe.id = p.persona_id
       join equipo e on e.id = p.equipo_id
       join tipo_equipo t on t.id = e.tipo_equipo_id
      where a.tipo = 'prestamo_vencido' and a.resuelto_en is null
        and pe.usuario_id = $1
        and p.fecha_devolucion is null
        and p.fecha_prevista = a.fecha_referencia
        and p.fecha_prevista < hoy.dia
      order by a.fecha_referencia, a.id`,
    [usuarioId],
  );
  return rows.map((fila) => ({
    id: fila.id,
    fechaReferencia: fila.fecha_referencia,
    diasDeRetraso: fila.dias_de_retraso,
    equipo: { id: fila.equipo_id, tipo: fila.tipo, numero: fila.numero },
    prestamoId: fila.prestamo_id,
  }));
}

export interface EquipoDisponible {
  id: number;
  tipo: string;
  numero: number;
}

// Los equipos que se pueden pedir, para cualquier cuenta con sesión: solo qué es y cuál. Sin número
// de serie, mantenimientos ni quién lo tuvo antes.
export async function listarEquiposDisponibles(bd: ConsultaBd): Promise<EquipoDisponible[]> {
  const { rows } = await bd.query<{ id: number; tipo: string; numero: number }>(
    `select e.id, t.nombre as tipo, e.numero
       from equipo e
       join tipo_equipo t on t.id = e.tipo_equipo_id
      where e.estado = $1
        and not exists (select 1 from prestamo p
                         where p.equipo_id = e.id and p.fecha_devolucion is null)
      order by t.nombre, e.numero`,
    [EstadoEquipo.DISPONIBLE],
  );
  return rows.map((fila) => ({ id: fila.id, tipo: fila.tipo, numero: fila.numero }));
}
