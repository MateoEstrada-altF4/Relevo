import type { ConsultaBd } from '../bd.ts';
import { codigoDe, VIOLACION_CHECK, VIOLACION_LLAVE_FORANEA, VIOLACION_UNICA } from '../errores.ts';
import { EstadoEquipo } from '../equipos/modelo.ts';
import { TAMANO_PAGINA } from './modelo.ts';
import type {
  ConsultaPrestamos,
  CorreccionPrestamo,
  DatosDevolucion,
  DatosPrestamoNuevo,
} from './validacion.ts';

export interface Prestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  persona: string;
  // Las fechas de un préstamo son DATE: viajan como "AAAA-MM-DD", sin hora ni zona.
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
  // Cómo volvió el equipo y la cuenta que registró la devolución; null mientras esté abierto.
  observacionesDevolucion: string | null;
  devolucionRegistradaPor: string | null;
  nota: string | null;
  // Nombre de la cuenta que lo registró.
  registradoPor: string;
  creadoEn: Date;
}

// Fila tal como sale de PostgreSQL.
interface FilaPrestamo {
  id: number;
  equipo_id: number;
  tipo: string;
  numero: number;
  persona: string;
  fecha_salida: string;
  fecha_prevista: string;
  fecha_devolucion: string | null;
  observaciones_devolucion: string | null;
  devolucion_registrada_por: string | null;
  nota: string | null;
  registrado_por: string;
  creado_en: Date;
}

// Los DATE se piden como texto (::text): convertidos a Date de JavaScript, la zona horaria
// podría correr la fecha un día.
// De dónde salen los préstamos (con su equipo, su persona y quienes registraron). La lista
// filtrada y los conteos usan las mismas uniones. `origen` es la tabla, salvo al corregir, que lee
// las filas que devuelve su propio update.
const desdePrestamo = (origen: string) => `
    from ${origen} p
    join equipo e on e.id = p.equipo_id
    join tipo_equipo t on t.id = e.tipo_equipo_id
    join persona pe on pe.id = p.persona_id
    join usuario u on u.id = p.registrado_por
    left join usuario ud on ud.id = p.devolucion_registrada_por`;

const DESDE_PRESTAMO = desdePrestamo('prestamo');

const selectPrestamo = (origen: string) => `
  select p.id, e.id as equipo_id, t.nombre as tipo, e.numero, pe.nombre as persona,
         p.fecha_salida::text as fecha_salida, p.fecha_prevista::text as fecha_prevista,
         p.fecha_devolucion::text as fecha_devolucion,
         p.observaciones_devolucion, ud.nombre as devolucion_registrada_por, p.nota,
         u.nombre as registrado_por, p.creado_en${desdePrestamo(origen)}`;

const SELECT_PRESTAMO = selectPrestamo('prestamo');

function aPrestamo(fila: FilaPrestamo): Prestamo {
  return {
    id: fila.id,
    equipo: { id: fila.equipo_id, tipo: fila.tipo, numero: fila.numero },
    persona: fila.persona,
    fechaSalida: fila.fecha_salida,
    fechaPrevista: fila.fecha_prevista,
    fechaDevolucion: fila.fecha_devolucion,
    observacionesDevolucion: fila.observaciones_devolucion,
    devolucionRegistradaPor: fila.devolucion_registrada_por,
    nota: fila.nota,
    registradoPor: fila.registrado_por,
    creadoEn: fila.creado_en,
  };
}

export interface PaginaPrestamos {
  prestamos: Prestamo[];
  // Cuántos préstamos cumplen el filtro y la búsqueda (todas las páginas), y la página que se
  // devuelve de las `paginas` que hay (siempre al menos 1).
  total: number;
  pagina: number;
  paginas: number;
  // Cuántos hay de cada estado en TODO el historial, sin filtro ni búsqueda: rotulan los filtros.
  conteos: { activos: number; vencidos: number; devueltos: number };
}

// "Sin acentos ni mayúsculas": las letras latinas con tilde pasan a su letra simple (la base no
// trae la extensión unaccent, y así "perez" encuentra a "Pérez" y "joao" a "João"). Cada letra
// simple lista sus variantes en minúscula; las mayúsculas se derivan, porque lower() de la base
// no siempre las convierte. `translate` cambia carácter por carácter, así que las dos cadenas
// salen de la misma tabla y tienen siempre el mismo largo.
const VARIANTES: Record<string, string> = {
  a: 'àáâãäåāăą',
  c: 'çćĉčċ',
  d: 'ďđ',
  e: 'èéêëēĕėęě',
  g: 'ĝğġģ',
  i: 'ìíîïĩīĭįı',
  l: 'ĺļľł',
  n: 'ñńņň',
  o: 'òóôõöøōŏő',
  r: 'ŕŗř',
  s: 'śŝşš',
  t: 'ţťŧ',
  u: 'ùúûüũūŭůűų',
  y: 'ýÿŷ',
  z: 'źżž',
};
const pares = Object.entries(VARIANTES).flatMap(([simple, variantes]) =>
  [...variantes, ...variantes.toUpperCase()].map((con) => [con, simple] as const),
);
const CON_ACENTO = pares.map(([con]) => con).join('');
const SIN_ACENTO = pares.map(([, simple]) => simple).join('');
const plegar = (texto: string) => `translate(lower(${texto}), '${CON_ACENTO}', '${SIN_ACENTO}')`;

// El texto donde se busca: el nombre del equipo tal como lo ve la persona ("Laptop 07", el tipo
// con su número de dos cifras) y el de quien lo tiene. DEBE coincidir con `nombreDe` en
// cliente/src/formato.ts: si ese formato cambia, la búsqueda dejaría de encontrar lo que se ve en
// pantalla (hay una prueba que busca por el nombre visible y avisa si se separan).
const TEXTO_BUSCABLE = `t.nombre || ' ' || case when e.numero < 10 then '0' || e.numero else e.numero::text end || ' ' || pe.nombre`;

// Para que `%`, `_` y `\\` de lo que escribe la persona se busquen como texto y no como comodines.
const escaparLike = (texto: string) => texto.replace(/[\\%_]/g, '\\$&');

// El orden de siempre: primero los abiertos, del que vence antes al que vence después; luego los
// devueltos, del más reciente al más antiguo. Se filtra por estado ("hoy" es la fecha de quien
// mira) y por lo que se busca (equipo o persona), y se devuelve una página con los conteos. Los
// valores van como parámetros; el `where` solo une fragmentos fijos.
export async function listarPrestamos(
  bd: ConsultaBd,
  consulta: ConsultaPrestamos,
): Promise<PaginaPrestamos> {
  const condiciones: string[] = [];
  const valores: unknown[] = [];
  const parametro = (valor: unknown) => `$${valores.push(valor)}`;
  if (consulta.estado === 'activos') {
    condiciones.push(
      `p.fecha_devolucion is null and p.fecha_prevista >= ${parametro(consulta.hoy)}::date`,
    );
  } else if (consulta.estado === 'vencidos') {
    condiciones.push(
      `p.fecha_devolucion is null and p.fecha_prevista < ${parametro(consulta.hoy)}::date`,
    );
  } else if (consulta.estado === 'devueltos') {
    condiciones.push('p.fecha_devolucion is not null');
  }
  if (consulta.q !== '') {
    const buscado = parametro(escaparLike(consulta.q));
    condiciones.push(
      `${plegar(TEXTO_BUSCABLE)}
         like '%' || ${plegar(`${buscado}::text`)} || '%' escape '\\'`,
    );
  }
  const donde = condiciones.length > 0 ? `where ${condiciones.join(' and ')}` : '';

  const { rows: cuenta } = await bd.query<{ n: number }>(
    `select count(*)::int as n${DESDE_PRESTAMO} ${donde}`,
    valores,
  );
  const total = cuenta[0].n;
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const pagina = Math.min(consulta.pagina, paginas);

  const { rows } = await bd.query<FilaPrestamo>(
    `${SELECT_PRESTAMO} ${donde}
     order by (p.fecha_devolucion is not null),
              case when p.fecha_devolucion is null then p.fecha_prevista end,
              p.fecha_devolucion desc, p.id desc
     limit ${TAMANO_PAGINA} offset ${(pagina - 1) * TAMANO_PAGINA}`,
    valores,
  );

  const { rows: conteos } = await bd.query<{
    activos: number;
    vencidos: number;
    devueltos: number;
  }>(
    `select count(*) filter (where fecha_devolucion is null and fecha_prevista >= $1::date)::int as activos,
            count(*) filter (where fecha_devolucion is null and fecha_prevista < $1::date)::int as vencidos,
            count(*) filter (where fecha_devolucion is not null)::int as devueltos
       from prestamo`,
    [consulta.hoy],
  );
  return { prestamos: rows.map(aPrestamo), total, pagina, paginas, conteos: conteos[0] };
}

export async function buscarPrestamo(bd: ConsultaBd, id: number): Promise<Prestamo | null> {
  const { rows } = await bd.query<FilaPrestamo>(`${SELECT_PRESTAMO} where p.id = $1`, [id]);
  return rows[0] ? aPrestamo(rows[0]) : null;
}

// El préstamo abierto que ganó la carrera por un equipo.
export interface Conflicto {
  prestamoId: number;
  persona: string;
  registradoPor: string;
  creadoEn: Date;
}

export type ResultadoRegistro =
  | { prestamo: Prestamo }
  | { problema: 'no-existe' }
  | { problema: 'no-disponible'; conflicto?: Conflicto }
  | { problema: 'devuelto-despues'; fecha: string };

// Registra el préstamo en UNA sola sentencia, así que es todo o nada: si el equipo no está
// disponible, no se crea la persona ni el préstamo. ConsultaBd no ofrece transacciones con
// BEGIN/COMMIT, pero PostgreSQL ejecuta cada sentencia (con todas sus partes "with") de forma
// atómica. Las partes:
//   eq:    pasa el equipo a "prestado" solo si estaba disponible y si ninguna devolución suya
//          es posterior a la salida (el historial de un equipo nunca se solapa).
//   per:   crea la persona si no existía (su nombre es único sin distinguir mayúsculas) y
//          devuelve su id. Si ya existía, "do update" la deja como estaba (conserva cómo se
//          escribió la primera vez) pero, a diferencia de "do nothing", devuelve su id. Esto
//          importa cuando otra petición crea el mismo nombre al mismo tiempo: la fila de la otra
//          no se vería con un select aparte dentro de esta sentencia, y el préstamo quedaría
//          sin persona.
export async function registrarPrestamo(
  bd: ConsultaBd,
  datos: DatosPrestamoNuevo,
  usuarioId: number,
): Promise<ResultadoRegistro> {
  let id: number | undefined;
  try {
    const { rows } = await bd.query<{ id: number }>(
      `with eq as (
         update equipo set estado = 'prestado', actualizado_en = now()
          where id = $1 and estado = 'disponible'
            and not exists (select 1 from prestamo
                             where equipo_id = $1 and fecha_devolucion > $3::date)
         returning id),
       per as (
         insert into persona (nombre) select $2::varchar where exists (select 1 from eq)
         on conflict ((lower(nombre))) do update set nombre = persona.nombre
         returning id)
       insert into prestamo
         (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista, nota)
       select eq.id, (select id from per), $5, $3::date, $4::date, $6 from eq
       returning id`,
      [
        datos.equipoId,
        datos.persona,
        datos.fechaSalida,
        datos.fechaPrevista,
        usuarioId,
        datos.nota,
      ],
    );
    id = rows[0]?.id;
  } catch (error) {
    // El índice "un equipo, un préstamo abierto" es la última barrera. Se diagnostica igual que
    // cuando el update no encontró el equipo libre, para devolver también quién se adelantó.
    if (codigoDe(error) === VIOLACION_UNICA) return diagnosticar(bd, datos);
    throw error;
  }

  if (id === undefined) return diagnosticar(bd, datos);
  const prestamo = await buscarPrestamo(bd, id);
  if (!prestamo) throw new Error(`El préstamo ${id} recién creado no se encontró`);
  return { prestamo };
}

// Si no se registró, averigua por qué para responder con el mensaje correcto. Cuando el equipo
// ya tiene un préstamo abierto (alguien se adelantó), devuelve también ese préstamo: así quien
// perdió la carrera ve quién la ganó, sin otra petición. Sin préstamo abierto (mantenimiento,
// de baja) no hay a quién señalar y el conflicto no va.
async function diagnosticar(
  bd: ConsultaBd,
  datos: DatosPrestamoNuevo,
): Promise<Exclude<ResultadoRegistro, { prestamo: Prestamo }>> {
  const { rows } = await bd.query<{
    estado: string;
    ultima: string | null;
    prestamo_id: number | null;
    persona: string | null;
    registrado_por: string | null;
    creado_en: Date | null;
  }>(
    `select e.estado,
            (select max(fecha_devolucion)::text from prestamo where equipo_id = e.id) as ultima,
            abierto.id as prestamo_id, abierto.persona, abierto.registrado_por, abierto.creado_en
       from equipo e
       left join lateral (
         select p.id, pe.nombre as persona, u.nombre as registrado_por, p.creado_en
           from prestamo p
           join persona pe on pe.id = p.persona_id
           join usuario u on u.id = p.registrado_por
          where p.equipo_id = e.id and p.fecha_devolucion is null
       ) abierto on true
      where e.id = $1`,
    [datos.equipoId],
  );
  const equipo = rows[0];
  if (!equipo) return { problema: 'no-existe' };
  if (
    equipo.estado === EstadoEquipo.DISPONIBLE &&
    equipo.ultima &&
    equipo.ultima > datos.fechaSalida
  ) {
    return { problema: 'devuelto-despues', fecha: equipo.ultima };
  }
  if (equipo.prestamo_id !== null) {
    return {
      problema: 'no-disponible',
      conflicto: {
        prestamoId: equipo.prestamo_id,
        persona: equipo.persona as string,
        registradoPor: equipo.registrado_por as string,
        creadoEn: equipo.creado_en as Date,
      },
    };
  }
  return { problema: 'no-disponible' };
}

// Nombres de quienes ya recibieron equipo, para sugerirlos al escribir "Recibe".
export async function listarPersonas(bd: ConsultaBd): Promise<string[]> {
  const { rows } = await bd.query<{ nombre: string }>(
    `select nombre from persona order by lower(nombre)`,
  );
  return rows.map((fila) => fila.nombre);
}

export type ResultadoCorreccion =
  { prestamo: Prestamo } | { problema: 'no-existe' | 'devuelto' | 'fechas' };

// Corrige la fecha prevista y/o la nota de un préstamo ABIERTO, en una sola sentencia, que además
// devuelve cómo quedó: si se leyera después, una eliminación podría colarse en medio y la
// respuesta sería "no existe" aunque la corrección sí se guardó. Si la fecha prevista cambia, la
// misma sentencia deja la fila "corregir_fecha" en la auditoría con la fecha de antes y la de
// después; cambiar solo la nota no se audita. Que la fecha nueva siga siendo posterior a la salida
// lo impone la base (prestamo_fechas_ck).
// El "for update" de la subconsulta "antes" importa cuando llegan dos correcciones a la vez:
// sin él, la segunda espera a la primera pero lee la fecha de antes de la foto vieja (la del
// inicio de su sentencia) y la auditoría deja de encadenar. Con él, esa lectura también espera
// el bloqueo de la fila y ve la fecha que dejó la primera.
export async function corregirPrestamo(
  bd: ConsultaBd,
  id: number,
  cambios: CorreccionPrestamo,
  usuarioId: number,
): Promise<ResultadoCorreccion> {
  let corregido: FilaPrestamo | undefined;
  try {
    const { rows } = await bd.query<FilaPrestamo>(
      `with cambio as (
         update prestamo p
            set fecha_prevista = coalesce($2::date, p.fecha_prevista),
                nota = case when $3::boolean then $4::text else p.nota end,
                actualizado_en = now()
           from (select id, fecha_prevista from prestamo where id = $1 for update) antes
          where p.id = antes.id and p.fecha_devolucion is null
         returning p.*, antes.fecha_prevista as antes),
       aud as (
         insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
         select $5, 'corregir_fecha', id, $6,
                jsonb_build_object('fecha_prevista',
                  jsonb_build_object('antes', antes::text, 'despues', fecha_prevista::text))
           from cambio where antes <> fecha_prevista)
       ${selectPrestamo('cambio')}`,
      [
        id,
        cambios.fechaPrevista ?? null,
        cambios.nota !== undefined,
        cambios.nota ?? null,
        usuarioId,
        cambios.motivo,
      ],
    );
    corregido = rows[0];
  } catch (error) {
    if (codigoDe(error) === VIOLACION_CHECK) return { problema: 'fechas' };
    throw error;
  }

  if (corregido) return { prestamo: aPrestamo(corregido) };
  // No se corrigió nada: o no existe, o ya se devolvió.
  return { problema: (await buscarPrestamo(bd, id)) ? 'devuelto' : 'no-existe' };
}

export type ResultadoEliminacion = 'eliminado' | 'no-existe' | 'devuelto';

// Elimina un préstamo ABIERTO que se registró por error, en una sola sentencia: borra el
// préstamo, deja el equipo "disponible" (solo si seguía "prestado", igual que al devolver: si
// pasó a mantenimiento, ese estado no se pisa) y anota "eliminar_prestamo" en la auditoría con el
// motivo y los datos mínimos. O pasa todo o no pasa nada. Si dos eliminaciones llegan a la vez,
// la segunda espera el bloqueo de la fila, ya no la encuentra y responde "no-existe".
// Los avisos del préstamo se borran solos (ON DELETE CASCADE).
// Después, aparte, se borra la persona si ya no tiene préstamos ni cuenta: así un nombre mal
// escrito no sigue saliendo en las sugerencias de "Recibe". Va aparte porque es limpieza, no
// parte del rastro. Si otro registro acaba de usar a esa persona (registrarPrestamo toma su fila
// con "on conflict ... do update"), la base no deja borrarla (llave foránea): se ignora y queda. Cualquier otro fallo de este paso
// solo se anota en el log: el préstamo ya se eliminó.
export async function eliminarPrestamo(
  bd: ConsultaBd,
  id: number,
  motivo: string,
  usuarioId: number,
): Promise<ResultadoEliminacion> {
  const { rows } = await bd.query<{ persona_id: number }>(
    `with borrado as (
       delete from prestamo where id = $1 and fecha_devolucion is null
       returning id, equipo_id, persona_id, fecha_salida, fecha_prevista, registrado_por),
     libre as (
       update equipo e set estado = 'disponible', actualizado_en = now()
         from borrado b where e.id = b.equipo_id and e.estado = 'prestado'),
     aud as (
       insert into auditoria (usuario_id, accion, registro_id, motivo, datos)
       select $2, 'eliminar_prestamo', b.id, $3,
              jsonb_build_object('equipo_id', b.equipo_id, 'persona', pe.nombre,
                                 'fecha_salida', b.fecha_salida::text,
                                 'fecha_prevista', b.fecha_prevista::text,
                                 'registrado_por', u.nombre,
                                 'registrado_por_id', b.registrado_por)
         from borrado b
         join persona pe on pe.id = b.persona_id
         join usuario u on u.id = b.registrado_por)
     select persona_id from borrado`,
    [id, usuarioId, motivo],
  );
  if (rows.length === 0) {
    return (await buscarPrestamo(bd, id)) ? 'devuelto' : 'no-existe';
  }
  try {
    await bd.query(
      `delete from persona
        where id = $1 and usuario_id is null
          and not exists (select 1 from prestamo where persona_id = $1)`,
      [rows[0].persona_id],
    );
  } catch (error) {
    // El préstamo ya está borrado y auditado: un fallo de esta limpieza no puede convertirse en
    // un 500 que haga creer que no se eliminó (el reintento daría 404). Solo se deja en el log.
    // La llave foránea es lo esperado cuando otro registro acaba de usar a la persona.
    if (codigoDe(error) !== VIOLACION_LLAVE_FORANEA) {
      console.error('No se pudo borrar la persona sin uso:', error);
    }
  }
  return 'eliminado';
}

export type ResultadoDevolucion =
  { prestamo: Prestamo } | { problema: 'no-existe' | 'devuelto' | 'antes-de-salida' };

// Cierra un préstamo ABIERTO en una sola sentencia: pone la fecha, quién la registró y las
// observaciones, y deja el equipo "disponible" solo si seguía "prestado" (si mientras tanto pasó
// a mantenimiento, ese estado no se pisa). Si dos devoluciones llegan a la vez, la segunda espera
// el bloqueo de la fila, ya no la encuentra abierta y responde "devuelto". Que la fecha no sea
// anterior a la salida lo impone la base (prestamo_devolucion_ck); si falla, la sentencia entera
// se deshace.
export async function devolverPrestamo(
  bd: ConsultaBd,
  id: number,
  datos: DatosDevolucion,
  usuarioId: number,
): Promise<ResultadoDevolucion> {
  let cerrado: boolean;
  try {
    const { rowCount } = await bd.query(
      `with cierre as (
         update prestamo
            set fecha_devolucion = $2::date, devolucion_registrada_por = $3,
                observaciones_devolucion = $4, actualizado_en = now()
          where id = $1 and fecha_devolucion is null
         returning equipo_id),
       libre as (
         update equipo e set estado = 'disponible', actualizado_en = now()
           from cierre c where e.id = c.equipo_id and e.estado = 'prestado'),
       -- El aviso de «préstamo vencido» deja de aplicar: se resuelve en esta misma sentencia, y
       -- solo si el cierre ocurrió (una segunda devolución no cierra nada y no lo toca).
       resueltos as (
         update aviso set resuelto_en = now()
          where prestamo_id = $1 and resuelto_en is null
            and exists (select 1 from cierre))
       select equipo_id from cierre`,
      [id, datos.fechaDevolucion, usuarioId, datos.observaciones],
    );
    cerrado = rowCount !== 0;
  } catch (error) {
    if (codigoDe(error) === VIOLACION_CHECK) return { problema: 'antes-de-salida' };
    throw error;
  }

  const prestamo = await buscarPrestamo(bd, id);
  if (!prestamo) return { problema: 'no-existe' };
  if (!cerrado) return { problema: 'devuelto' };
  return { prestamo };
}

// Todos los préstamos de un equipo, del más reciente al más antiguo: «quién lo ha tenido» (la
// ficha del equipo). null si el equipo no existe; una lista vacía si nunca se ha prestado.
export async function listarPrestamosDeEquipo(
  bd: ConsultaBd,
  equipoId: number,
): Promise<Prestamo[] | null> {
  const { rows: equipo } = await bd.query(`select 1 from equipo where id = $1`, [equipoId]);
  if (equipo.length === 0) return null;
  const { rows } = await bd.query<FilaPrestamo>(
    `${SELECT_PRESTAMO} where p.equipo_id = $1 order by p.fecha_salida desc, p.id desc`,
    [equipoId],
  );
  return rows.map(aPrestamo);
}
