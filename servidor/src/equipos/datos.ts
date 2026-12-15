import type { ConsultaBd } from '../bd.ts';
import { codigoDe, VIOLACION_CHECK, VIOLACION_LLAVE_FORANEA, VIOLACION_UNICA } from '../errores.ts';
import { EstadoEquipo } from './modelo.ts';
import type { CambiosEquipo, DatosEquipoNuevo, FiltrosEquipos } from './validacion.ts';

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
  // Quién lo tiene ahora: la persona de su préstamo abierto, o null si no está prestado.
  con: string | null;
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
  con: string | null;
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
            or exists (select 1 from mantenimiento m where m.equipo_id = e.id)) as tiene_historial,
         (select pe.nombre from prestamo p join persona pe on pe.id = p.persona_id
           where p.equipo_id = e.id and p.fecha_devolucion is null) as con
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
    con: fila.con,
  };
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

// Id del tipo con ese nombre, o null si no está en el catálogo.
async function buscarIdTipo(bd: ConsultaBd, nombre: string): Promise<number | null> {
  const { rows } = await bd.query<{ id: number }>('select id from tipo_equipo where nombre = $1', [
    nombre,
  ]);
  return rows[0]?.id ?? null;
}

export async function listarEquipos(
  bd: ConsultaBd,
  filtros: FiltrosEquipos = {},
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

export type ResultadoCrear =
  { equipo: Equipo } | { problema: 'tipo' | 'numero' | 'serie' | 'fechas' };

// Número automático: si no llega "numero", se asigna el mayor de su tipo + 1 (el 13 después
// del 12). Dos decisiones:
//
// - El número de un equipo ELIMINADO sí puede volver a usarse. Solo se elimina un equipo sin
//   historial (ni préstamos ni mantenimientos: lo impide ON DELETE RESTRICT), es decir, uno
//   creado por error, así que no hay registros que se puedan confundir. Un equipo dado de BAJA
//   conserva su fila, y con ella su número, para siempre. En la auditoría, cada equipo eliminado
//   se distingue por registro_id: su id, que la base nunca reutiliza (GENERATED AS IDENTITY).
// - Si dos administradores crean a la vez un equipo del mismo tipo sin número, los dos calculan
//   el mismo y el índice único rechaza al segundo. Como ese número no lo eligió la persona, se
//   reintenta UNA vez: con el primero ya guardado, el cálculo da el siguiente. Si el número lo
//   escribió la persona, el choque es real y se responde 409.
export async function crearEquipo(
  bd: ConsultaBd,
  datos: DatosEquipoNuevo,
): Promise<ResultadoCrear> {
  const resultado = await insertarEquipo(bd, datos);
  const numeroAutomatico = datos.numero === undefined;
  if (numeroAutomatico && 'problema' in resultado && resultado.problema === 'numero') {
    return insertarEquipo(bd, datos);
  }
  return resultado;
}

async function insertarEquipo(bd: ConsultaBd, datos: DatosEquipoNuevo): Promise<ResultadoCrear> {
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

  // El tipo se busca antes en el catálogo: si no existe se dice así, sin esperar a que la base
  // falle por otra razón.
  if (cambios.tipo !== undefined) {
    const tipoId = await buscarIdTipo(bd, cambios.tipo);
    if (tipoId === null) return { problema: 'tipo' };
    agregar('tipo_equipo_id', tipoId);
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

export type ResultadoEnvio =
  { equipo: Equipo } | { problema: 'no-existe' | 'de-baja' | 'prestado' | 'en-mantenimiento' };

// Manda un equipo DISPONIBLE a mantenimiento: desde ese momento no se puede prestar. Una sola
// sentencia con la condición en el `where`: si dos envíos llegan a la vez, el segundo espera el
// bloqueo de la fila, ya no la encuentra disponible y responde "en-mantenimiento". Un equipo
// prestado no se manda (primero se devuelve) ni uno de baja. Las fechas de último y próximo
// mantenimiento no cambian: esas las mueve registrar el mantenimiento hecho.
export async function enviarAMantenimiento(bd: ConsultaBd, id: number): Promise<ResultadoEnvio> {
  const { rowCount } = await bd.query(
    `update equipo set estado = 'en_mantenimiento', actualizado_en = now()
      where id = $1 and estado = 'disponible'`,
    [id],
  );
  const equipo = await buscarEquipo(bd, id);
  if (!equipo) return { problema: 'no-existe' };
  if (rowCount === 0) {
    const problemas = {
      [EstadoEquipo.PRESTADO]: 'prestado',
      [EstadoEquipo.DE_BAJA]: 'de-baja',
      [EstadoEquipo.EN_MANTENIMIENTO]: 'en-mantenimiento',
    } as const;
    // "disponible" no puede llegar aquí con rowCount 0, salvo que cambiara entre las dos consultas:
    // se trata como el equipo que ya estaba en mantenimiento.
    return { problema: problemas[equipo.estado as keyof typeof problemas] ?? 'en-mantenimiento' };
  }
  return { equipo };
}

export type ResultadoRegistroMantenimiento =
  | { equipo: Equipo; mantenimiento: { id: number; fecha: string; descripcion: string } }
  | { problema: 'no-existe' | 'de-baja' | 'prestado' };

// Anota un mantenimiento YA HECHO en una sola sentencia: guarda la fila del historial, mueve el
// último mantenimiento del equipo y le calcula el próximo, y lo deja "disponible" (venía de
// "en_mantenimiento", o era un mantenimiento preventivo de uno disponible). Un equipo prestado o
// de baja no se atiende. La fila del equipo se bloquea (for update): dos registros a la vez se
// hacen uno tras otro, y el segundo ve las fechas que dejó el primero.
//
// Las fechas, con la fecha F del mantenimiento y las que el equipo ya tenía:
// - Si F no es anterior al último (o no había último): el último pasa a ser F, y el próximo es
//   F + la frecuencia en meses. Sin frecuencia, el próximo que había se conserva si sigue siendo
//   posterior a F, y si no se deja vacío (la base exige próximo > último).
// - Si F es anterior al último (se anota tarde algo viejo): solo entra al historial; las fechas
//   del equipo no retroceden.
export async function registrarMantenimiento(
  bd: ConsultaBd,
  id: number,
  usuarioId: number,
  datos: { fecha: string; descripcion: string },
): Promise<ResultadoRegistroMantenimiento> {
  const { rows } = await bd.query<{ id: number | null }>(
    `with objetivo as (
       select id, ultimo_mantenimiento as ultimo, proximo_mantenimiento as proximo,
              frecuencia_mantenimiento_meses as frecuencia
         from equipo
        where id = $1 and estado in ('disponible', 'en_mantenimiento')
          for update),
     nuevo as (
       insert into mantenimiento (equipo_id, registrado_por, fecha, descripcion)
       select id, $2, $3::date, $4 from objetivo
       returning id),
     cambio as (
       update equipo e
          set estado = 'disponible',
              ultimo_mantenimiento = greatest(o.ultimo, $3::date),
              proximo_mantenimiento = case
                when o.ultimo is not null and $3::date < o.ultimo then o.proximo
                when o.frecuencia is not null then ($3::date + make_interval(months => o.frecuencia))::date
                when o.proximo > $3::date then o.proximo
              end,
              actualizado_en = now()
         from objetivo o
        where e.id = o.id
       returning e.proximo_mantenimiento as nuevo_proximo),
     -- Los avisos de «mantenimiento pendiente» de este equipo se resuelven solo si el mantenimiento
     -- movió su calendario: su próximo mantenimiento cambió (o quedó vacío). Si se anota tarde algo
     -- viejo, o con la misma fecha del último y sin frecuencia, el próximo queda igual, el problema
     -- sigue siendo real y resolver el aviso lo escondería para siempre (la clave única impide
     -- crear otro con esa misma fecha).
     resueltos as (
       update aviso
          set resuelto_en = now(), mantenimiento_id = (select id from nuevo)
        where equipo_id = $1 and tipo = 'mantenimiento_pendiente' and resuelto_en is null
          and exists (select 1 from nuevo)
          and fecha_referencia is distinct from (select nuevo_proximo from cambio))
     select (select id from nuevo) as id`,
    [id, usuarioId, datos.fecha, datos.descripcion],
  );
  const equipo = await buscarEquipo(bd, id);
  if (!equipo) return { problema: 'no-existe' };
  const mantenimientoId = rows[0]?.id;
  if (mantenimientoId === null || mantenimientoId === undefined) {
    return { problema: equipo.estado === EstadoEquipo.DE_BAJA ? 'de-baja' : 'prestado' };
  }
  return { equipo, mantenimiento: { id: mantenimientoId, ...datos } };
}

// Un servicio del historial de un equipo, tal como lo ve la pantalla.
export interface Mantenimiento {
  id: number;
  // DATE: viaja como "AAAA-MM-DD", sin hora ni zona (igual que las fechas del equipo).
  fecha: string;
  descripcion: string;
  // Nombre de la cuenta que lo anotó.
  registradoPor: string;
  creadoEn: Date;
}

// Historial de mantenimientos de un equipo: el servicio más reciente primero. Si dos son del
// mismo día, va antes el que se anotó después (id mayor). Devuelve null si el equipo no existe;
// uno dado de baja sí conserva su historial. Un equipo sin servicios devuelve una lista vacía.
export async function listarMantenimientos(
  bd: ConsultaBd,
  equipoId: number,
): Promise<Mantenimiento[] | null> {
  // Las columnas de mantenimiento y usuario vienen de un left join: si el equipo no tiene
  // servicios, todas llegan nulas. El tipo lo dice, y el bucle de abajo las descarta.
  const { rows } = await bd.query<{
    id: number | null;
    fecha: string | null;
    descripcion: string | null;
    registrado_por: string | null;
    creado_en: Date | null;
  }>(
    `select m.id, m.fecha::text as fecha, m.descripcion, u.nombre as registrado_por, m.creado_en
       from equipo e
       left join mantenimiento m on m.equipo_id = e.id
       left join usuario u on u.id = m.registrado_por
      where e.id = $1
      order by m.fecha desc, m.id desc`,
    [equipoId],
  );
  // Con el left join, un equipo existente sin servicios da una fila con todo nulo; uno que no
  // existe no da ninguna.
  if (rows.length === 0) return null;
  const servicios: Mantenimiento[] = [];
  for (const fila of rows) {
    // Revisar cada columna es lo que deja a TypeScript comprobar el armado del resultado.
    if (
      fila.id === null ||
      fila.fecha === null ||
      fila.descripcion === null ||
      fila.registrado_por === null ||
      fila.creado_en === null
    ) {
      continue;
    }
    servicios.push({
      id: fila.id,
      fecha: fila.fecha,
      descripcion: fila.descripcion,
      registradoPor: fila.registrado_por,
      creadoEn: fila.creado_en,
    });
  }
  return servicios;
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
    return { problema: equipo.estado === EstadoEquipo.DE_BAJA ? 'de-baja' : 'prestado' };
  }
  if (!equipo) return { problema: 'no-existe' };
  return { equipo };
}
