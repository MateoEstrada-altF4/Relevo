import type { ConsultaBd } from '../bd.ts';

export const ESTADOS_EQUIPO = ['disponible', 'prestado', 'en_mantenimiento', 'de_baja'] as const;
export type EstadoEquipo = (typeof ESTADOS_EQUIPO)[number];

export interface Equipo {
  id: number;
  tipo: string;
  numero: number;
  numeroSerie: string | null;
  estado: EstadoEquipo;
  // Las fechas de mantenimiento son DATE: viajan como "AAAA-MM-DD", sin hora ni zona.
  ultimoMantenimiento: string | null;
  proximoMantenimiento: string | null;
  frecuenciaMantenimientoMeses: number | null;
  dadoDeBajaEn: Date | null;
  // Cuántos préstamos ha tenido, y si tiene historial de cualquier tipo (préstamos o
  // mantenimientos). La pantalla lo usa para ofrecer "Eliminar" (sin historial) o
  // "Dar de baja" (con historial); la regla real la sigue imponiendo el servidor.
  prestamos: number;
  tieneHistorial: boolean;
}

// Fila tal como sale de PostgreSQL (columnas en minúsculas con guion bajo).
interface FilaEquipo {
  id: number;
  tipo: string;
  numero: number;
  numero_serie: string | null;
  estado: EstadoEquipo;
  ultimo_mantenimiento: string | null;
  proximo_mantenimiento: string | null;
  frecuencia_mantenimiento_meses: number | null;
  dado_de_baja_en: Date | null;
  prestamos: number;
  tiene_historial: boolean;
}

// Los DATE se piden como texto (::text): si el driver los convirtiera a Date de JavaScript,
// la zona horaria podría correr la fecha un día.
const SELECT_EQUIPO = `
  select e.id, t.nombre as tipo, e.numero, e.numero_serie, e.estado,
         e.ultimo_mantenimiento::text as ultimo_mantenimiento,
         e.proximo_mantenimiento::text as proximo_mantenimiento,
         e.frecuencia_mantenimiento_meses, e.dado_de_baja_en,
         (select count(*)::int from prestamo p where p.equipo_id = e.id) as prestamos,
         (exists (select 1 from prestamo p where p.equipo_id = e.id)
            or exists (select 1 from mantenimiento m where m.equipo_id = e.id)) as tiene_historial
    from equipo e
    join tipo_equipo t on t.id = e.tipo_equipo_id`;

function aEquipo(fila: FilaEquipo): Equipo {
  return {
    id: fila.id,
    tipo: fila.tipo,
    numero: fila.numero,
    numeroSerie: fila.numero_serie,
    estado: fila.estado,
    ultimoMantenimiento: fila.ultimo_mantenimiento,
    proximoMantenimiento: fila.proximo_mantenimiento,
    frecuenciaMantenimientoMeses: fila.frecuencia_mantenimiento_meses,
    dadoDeBajaEn: fila.dado_de_baja_en,
    prestamos: fila.prestamos,
    tieneHistorial: fila.tiene_historial,
  };
}

// Códigos de error de PostgreSQL que esta capa traduce a respuestas del servidor.
const VIOLACION_UNICA = '23505';
const VIOLACION_NO_NULO = '23502';
const VIOLACION_CHECK = '23514';
const VIOLACION_LLAVE_FORANEA = '23503';

function codigoDe(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

// El conflicto de unicidad es del número de inventario o del número de serie.
function conflictoDe(error: unknown): 'numero' | 'serie' {
  const restriccion = (error as { constraint?: string }).constraint ?? '';
  return restriccion.includes('numero_serie') ? 'serie' : 'numero';
}

export async function listarTipos(bd: ConsultaBd): Promise<string[]> {
  const { rows } = await bd.query<{ nombre: string }>('select nombre from tipo_equipo order by id');
  return rows.map((fila) => fila.nombre);
}

export async function listarEquipos(
  bd: ConsultaBd,
  filtros: { tipo?: string; estado?: EstadoEquipo } = {},
): Promise<Equipo[]> {
  const { rows } = await bd.query<FilaEquipo>(
    `${SELECT_EQUIPO}
      where ($1::text is null or t.nombre = $1)
        and ($2::text is null or e.estado = $2)
      order by t.nombre, e.numero`,
    [filtros.tipo ?? null, filtros.estado ?? null],
  );
  return rows.map(aEquipo);
}

export async function buscarEquipo(bd: ConsultaBd, id: number): Promise<Equipo | null> {
  const { rows } = await bd.query<FilaEquipo>(`${SELECT_EQUIPO} where e.id = $1`, [id]);
  return rows[0] ? aEquipo(rows[0]) : null;
}

export interface DatosEquipoNuevo {
  tipo: string;
  numero?: number;
  numeroSerie?: string | null;
  frecuenciaMantenimientoMeses?: number | null;
  ultimoMantenimiento?: string | null;
  proximoMantenimiento?: string | null;
}

export type ResultadoCrear =
  { equipo: Equipo } | { problema: 'tipo' | 'numero' | 'serie' | 'fechas' };

// Si no llega "numero", se asigna el siguiente libre de su tipo (el 13 después del 12).
export async function crearEquipo(
  bd: ConsultaBd,
  datos: DatosEquipoNuevo,
): Promise<ResultadoCrear> {
  try {
    const { rows } = await bd.query<{ id: number }>(
      `insert into equipo (tipo_equipo_id, numero, numero_serie, frecuencia_mantenimiento_meses,
                           ultimo_mantenimiento, proximo_mantenimiento)
       select t.id,
              coalesce($2::int, (select coalesce(max(numero), 0) + 1 from equipo where tipo_equipo_id = t.id)),
              $3, $4::int, $5::date, $6::date
         from tipo_equipo t
        where t.nombre = $1
       returning id`,
      [
        datos.tipo,
        datos.numero ?? null,
        datos.numeroSerie ?? null,
        datos.frecuenciaMantenimientoMeses ?? null,
        datos.ultimoMantenimiento ?? null,
        datos.proximoMantenimiento ?? null,
      ],
    );
    if (rows.length === 0) return { problema: 'tipo' };
    const equipo = await buscarEquipo(bd, rows[0].id);
    if (!equipo) throw new Error('El equipo recién creado no se encontró');
    return { equipo };
  } catch (error) {
    const codigo = codigoDe(error);
    if (codigo === VIOLACION_UNICA) return { problema: conflictoDe(error) };
    if (codigo === VIOLACION_CHECK) return { problema: 'fechas' };
    throw error;
  }
}

export interface CambiosEquipo {
  tipo?: string;
  numero?: number;
  numeroSerie?: string | null;
  frecuenciaMantenimientoMeses?: number | null;
  ultimoMantenimiento?: string | null;
  proximoMantenimiento?: string | null;
}

export type ResultadoActualizar =
  | { equipo: Equipo }
  | { problema: 'no-existe' | 'de-baja' | 'tipo' | 'numero' | 'serie' | 'fechas' };

// Solo toca las columnas que llegan. El estado no se cambia desde aquí: lo mueven los
// préstamos, el mantenimiento y la baja.
export async function actualizarEquipo(
  bd: ConsultaBd,
  id: number,
  cambios: CambiosEquipo,
): Promise<ResultadoActualizar> {
  const asignaciones: string[] = [];
  const valores: unknown[] = [id];
  const agregar = (columna: string, valor: unknown, molde = '') => {
    valores.push(valor);
    asignaciones.push(`${columna} = $${valores.length}${molde}`);
  };

  if (cambios.tipo !== undefined) {
    valores.push(cambios.tipo);
    asignaciones.push(
      `tipo_equipo_id = (select id from tipo_equipo where nombre = $${valores.length})`,
    );
  }
  if (cambios.numero !== undefined) agregar('numero', cambios.numero);
  if (cambios.numeroSerie !== undefined) agregar('numero_serie', cambios.numeroSerie);
  if (cambios.frecuenciaMantenimientoMeses !== undefined) {
    agregar('frecuencia_mantenimiento_meses', cambios.frecuenciaMantenimientoMeses);
  }
  if (cambios.ultimoMantenimiento !== undefined) {
    agregar('ultimo_mantenimiento', cambios.ultimoMantenimiento, '::date');
  }
  if (cambios.proximoMantenimiento !== undefined) {
    agregar('proximo_mantenimiento', cambios.proximoMantenimiento, '::date');
  }

  try {
    const { rowCount } = await bd.query(
      `update equipo
          set ${asignaciones.join(', ')}, actualizado_en = now()
        where id = $1 and estado <> 'de_baja'`,
      valores,
    );
    if (rowCount === 0) {
      return { problema: (await buscarEquipo(bd, id)) ? 'de-baja' : 'no-existe' };
    }
  } catch (error) {
    const codigo = codigoDe(error);
    if (codigo === VIOLACION_UNICA) return { problema: conflictoDe(error) };
    if (codigo === VIOLACION_NO_NULO) return { problema: 'tipo' };
    if (codigo === VIOLACION_CHECK) return { problema: 'fechas' };
    throw error;
  }

  const equipo = await buscarEquipo(bd, id);
  if (!equipo) return { problema: 'no-existe' };
  return { equipo };
}

export type ResultadoEliminar = 'eliminado' | 'no-existe' | 'con-historial';

// Borra el equipo y deja su rastro en la auditoría en UNA sola sentencia: si algo falla
// (por ejemplo, el equipo tiene préstamos), no se borra ni se anota nada. Los préstamos y
// el mantenimiento apuntan al equipo con ON DELETE RESTRICT, así que la base misma impide
// borrar uno con historial.
export async function eliminarEquipo(
  bd: ConsultaBd,
  id: number,
  usuarioId: number,
): Promise<ResultadoEliminar> {
  try {
    const { rowCount } = await bd.query(
      `with borrado as (
         delete from equipo where id = $1
         returning id, tipo_equipo_id, numero, numero_serie, estado
       )
       insert into auditoria (usuario_id, accion, registro_id, datos)
       select $2, 'eliminar_equipo', id,
              jsonb_build_object('tipo_equipo_id', tipo_equipo_id, 'numero', numero,
                                 'numero_serie', numero_serie, 'estado', estado)
         from borrado`,
      [id, usuarioId],
    );
    return rowCount === 0 ? 'no-existe' : 'eliminado';
  } catch (error) {
    if (codigoDe(error) === VIOLACION_LLAVE_FORANEA) return 'con-historial';
    throw error;
  }
}

export type ResultadoBaja = { equipo: Equipo } | { problema: 'no-existe' | 'de-baja' | 'prestado' };

// Retira el equipo del inventario conservando sus registros. Si tiene un préstamo abierto
// (estado "prestado") no se puede: primero hay que registrar la devolución.
export async function darDeBajaEquipo(
  bd: ConsultaBd,
  id: number,
  usuarioId: number,
  motivo: string,
): Promise<ResultadoBaja> {
  const { rowCount } = await bd.query(
    `with baja as (
       update equipo
          set estado = 'de_baja', dado_de_baja_en = now(), actualizado_en = now()
        where id = $1 and estado in ('disponible', 'en_mantenimiento')
       returning id, tipo_equipo_id, numero, numero_serie
     )
     insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
     select $2, 'baja_equipo', id, $3,
            jsonb_build_object('tipo_equipo_id', tipo_equipo_id, 'numero', numero,
                               'numero_serie', numero_serie)
       from baja`,
    [id, usuarioId, motivo],
  );

  const equipo = await buscarEquipo(bd, id);
  if (rowCount === 0) {
    if (!equipo) return { problema: 'no-existe' };
    return { problema: equipo.estado === 'de_baja' ? 'de-baja' : 'prestado' };
  }
  if (!equipo) return { problema: 'no-existe' };
  return { equipo };
}
