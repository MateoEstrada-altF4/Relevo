import type { ConsultaBd } from '../bd.ts';
import type { DatosConfiguracion } from './validacion.ts';

// Cuántas corridas trae cada página de la lista.
export const TAMANO_PAGINA = 10;

export interface ConfiguracionRevision {
  // «HH:MM», sin segundos ni zona: es la hora local de `zonaHoraria`.
  hora: string;
  zonaHoraria: string;
  // Instante (UTC) del último cambio.
  actualizadoEn: Date;
}

export async function leerConfiguracion(bd: ConsultaBd): Promise<ConfiguracionRevision> {
  const { rows } = await bd.query<{ hora: string; zona_horaria: string; actualizado_en: Date }>(
    `select to_char(hora_revision, 'HH24:MI') as hora, zona_horaria, actualizado_en
       from configuracion`,
  );
  return {
    hora: rows[0].hora,
    zonaHoraria: rows[0].zona_horaria,
    actualizadoEn: rows[0].actualizado_en,
  };
}

export type ResultadoGuardado =
  { configuracion: ConfiguracionRevision; cambiada: boolean } | { problema: 'zona-desconocida' };

// Guarda la hora y la zona de la revisión diaria. El reloj (reloj.ts) lee la tabla cada minuto,
// así que el cambio rige desde el minuto siguiente, sin reiniciar nada.
//
// El cambio y su rastro (`cambiar_revision`, con la hora y la zona de antes y de después) van en
// UNA sola sentencia. `antes` bloquea la fila (`for update`): si dos administradores guardan a la
// vez, la segunda espera y su «antes» es lo que dejó la primera, así que el rastro cuenta la
// verdad. Guardar lo mismo que ya había no cambia nada ni deja rastro. La zona debe existir también
// para PostgreSQL (la revisión calcula «hoy» con `at time zone`): se busca en su catálogo sin
// distinguir mayúsculas y se guarda con la ortografía que ese catálogo tiene («asia/kolkata» →
// «Asia/Kolkata»), no con la que da Intl, que para algunas zonas es el nombre viejo.
export async function guardarConfiguracion(
  bd: ConsultaBd,
  datos: DatosConfiguracion,
  usuarioId: number,
): Promise<ResultadoGuardado> {
  const { rows } = await bd.query<{ cambiadas: number; zona_conocida: boolean }>(
    `with zona as (
       select name from pg_timezone_names
        where lower(name) = lower($2::text)
        order by name = $2::text desc, name
        limit 1
     ),
     antes as (
       select id, to_char(hora_revision, 'HH24:MI') as hora, zona_horaria as zona
         from configuracion
          for update
     ),
     cambio as (
       update configuracion c
          set hora_revision = $1::time, zona_horaria = z.name, actualizado_en = now()
         from antes a, zona z
        where c.id = a.id
          and (a.hora <> $1::text or a.zona <> z.name)
       returning a.hora as hora_antes, a.zona as zona_antes, z.name as zona_nueva
     ),
     rastro as (
       insert into auditoria (usuario_id, accion, registro_id, datos)
       select $3::int, 'cambiar_revision', 1,
              jsonb_build_object('antes', jsonb_build_object('hora', hora_antes, 'zona', zona_antes),
                                 'despues', jsonb_build_object('hora', $1::text, 'zona', zona_nueva))
         from cambio
       returning id
     )
     select (select count(*) from cambio)::int as cambiadas,
            exists (select 1 from zona) as zona_conocida`,
    [datos.hora, datos.zonaHoraria, usuarioId],
  );
  if (!rows[0].zona_conocida) return { problema: 'zona-desconocida' };
  return { configuracion: await leerConfiguracion(bd), cambiada: rows[0].cambiadas > 0 };
}

export interface Ejecucion {
  id: number;
  // Instantes (UTC): el cliente los convierte a la zona de quien mira.
  iniciadoEn: Date;
  finalizadoEn: Date | null;
  estado: 'en_curso' | 'correcta' | 'fallida';
  prestamosVencidos: number;
  mantenimientosPendientes: number;
  avisosCreados: number;
  error: string | null;
}

export interface PaginaEjecuciones {
  ejecuciones: Ejecucion[];
  total: number;
  pagina: number;
  paginas: number;
}

interface FilaEjecucion {
  id: number;
  iniciado_en: Date;
  finalizado_en: Date | null;
  estado: Ejecucion['estado'];
  prestamos_vencidos: number;
  mantenimientos_pendientes: number;
  avisos_creados: number;
  error: string | null;
}

// Las corridas de la revisión, de la más reciente a la más antigua, por páginas. Una página que
// no existe devuelve la última. Solo lee (las corridas las escribe `revisar`).
export async function listarEjecuciones(
  bd: ConsultaBd,
  consulta: { pagina: number },
): Promise<PaginaEjecuciones> {
  const { rows: cuenta } = await bd.query<{ n: number }>(
    `select count(*)::int as n from ejecucion_revision`,
  );
  const total = cuenta[0].n;
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const pagina = Math.min(consulta.pagina, paginas);
  const { rows } = await bd.query<FilaEjecucion>(
    `select id, iniciado_en, finalizado_en, estado, prestamos_vencidos,
            mantenimientos_pendientes, avisos_creados, error
       from ejecucion_revision
      order by iniciado_en desc, id desc
      limit ${TAMANO_PAGINA} offset ${(pagina - 1) * TAMANO_PAGINA}`,
  );
  return {
    ejecuciones: rows.map((fila) => ({
      id: fila.id,
      iniciadoEn: fila.iniciado_en,
      finalizadoEn: fila.finalizado_en,
      estado: fila.estado,
      prestamosVencidos: fila.prestamos_vencidos,
      mantenimientosPendientes: fila.mantenimientos_pendientes,
      avisosCreados: fila.avisos_creados,
      error: fila.error,
    })),
    total,
    pagina,
    paginas,
  };
}
