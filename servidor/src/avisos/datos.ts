import type { ConsultaBd } from '../bd.ts';

export interface Aviso {
  id: number;
  tipo: 'prestamo_vencido' | 'mantenimiento_pendiente';
  // La fecha que venció (préstamo) o en la que tocaba el mantenimiento: viaja como «AAAA-MM-DD».
  fechaReferencia: string;
  // Hoy menos fechaReferencia, en días (0 = toca hoy). «Hoy» es el de la zona de configuracion.
  diasDeRetraso: number;
  // El equipo de siempre: el del préstamo vencido, o el que necesita mantenimiento.
  equipo: { id: number; tipo: string; numero: number };
  // Solo en los avisos de préstamo vencido.
  prestamo: { id: number; persona: string } | null;
}

export interface UltimaRevision {
  iniciadoEn: Date;
  estado: 'en_curso' | 'correcta' | 'fallida';
  avisosCreados: number;
  // El mensaje de la base puede traer nombres de tablas o de restricciones: solo se entrega al
  // administrador (ver `conErrorCompleto`). Para los demás es siempre null.
  error: string | null;
}

export interface ListaAvisos {
  avisos: Aviso[];
  total: number;
  ultimaRevision: UltimaRevision | null;
  // La zona horaria de la revisión (tabla configuracion), para mostrar su hora como corresponde.
  zonaHoraria: string;
}

interface FilaAviso {
  id: number;
  tipo: Aviso['tipo'];
  fecha_referencia: string;
  dias_de_retraso: number;
  equipo_id: number;
  equipo_tipo: string;
  equipo_numero: number;
  prestamo_id: number | null;
  persona: string | null;
}

// Los avisos abiertos cuyo problema SIGUE siendo real, del más atrasado al menos. Un aviso se
// guarda una vez y no cambia; lo que cambia es el mundo: el préstamo se devolvió, se corrigió su
// fecha, el equipo se mandó a mantenimiento o a baja. Esa comprobación va en la propia consulta,
// así la lista nunca muestra algo ya atendido, también cuando el aviso no se marca como resuelto
// (equipo dado de baja, fecha corregida; devolver o mantener sí lo marcan, `resuelto_en`). La fecha de hoy es la de la zona de la tabla configuracion, como en la
// revisión.
export async function listarAvisos(
  bd: ConsultaBd,
  opciones: { conErrorCompleto: boolean },
): Promise<ListaAvisos> {
  const { rows } = await bd.query<FilaAviso>(
    `with hoy as (
       select (now() at time zone zona_horaria)::date as dia from configuracion
     )
     select a.id, a.tipo, a.fecha_referencia::text as fecha_referencia,
            (hoy.dia - a.fecha_referencia)::int as dias_de_retraso,
            e.id as equipo_id, t.nombre as equipo_tipo, e.numero as equipo_numero,
            p.id as prestamo_id, pe.nombre as persona
       from aviso a
      cross join hoy
       left join prestamo p on p.id = a.prestamo_id
       left join persona pe on pe.id = p.persona_id
       join equipo e on e.id = coalesce(a.equipo_id, p.equipo_id)
       join tipo_equipo t on t.id = e.tipo_equipo_id
      where a.resuelto_en is null
        and (
          (a.tipo = 'prestamo_vencido'
             and p.fecha_devolucion is null
             and p.fecha_prevista = a.fecha_referencia
             and p.fecha_prevista < hoy.dia)
          or
          (a.tipo = 'mantenimiento_pendiente'
             and e.estado in ('disponible', 'prestado')
             and e.proximo_mantenimiento = a.fecha_referencia
             and e.proximo_mantenimiento <= hoy.dia)
        )
      order by a.fecha_referencia, a.id`,
  );
  const { rows: corridas } = await bd.query<{
    iniciado_en: Date;
    estado: UltimaRevision['estado'];
    avisos_creados: number;
    error: string | null;
  }>(
    `select iniciado_en, estado, avisos_creados, error from ejecucion_revision
      order by iniciado_en desc, id desc limit 1`,
  );
  const { rows: configuracion } = await bd.query<{ zona_horaria: string }>(
    `select zona_horaria from configuracion`,
  );
  const avisos = rows.map((fila) => ({
    id: fila.id,
    tipo: fila.tipo,
    fechaReferencia: fila.fecha_referencia,
    diasDeRetraso: fila.dias_de_retraso,
    equipo: { id: fila.equipo_id, tipo: fila.equipo_tipo, numero: fila.equipo_numero },
    prestamo:
      fila.prestamo_id === null ? null : { id: fila.prestamo_id, persona: fila.persona as string },
  }));
  const ultima = corridas[0];
  return {
    avisos,
    total: avisos.length,
    ultimaRevision: ultima
      ? {
          iniciadoEn: ultima.iniciado_en,
          estado: ultima.estado,
          avisosCreados: ultima.avisos_creados,
          error: opciones.conErrorCompleto ? ultima.error : null,
        }
      : null,
    zonaHoraria: configuracion[0].zona_horaria,
  };
}
