import type { ConsultaBd } from '../bd.ts';
import type { DatosPrestamoNuevo } from './validacion.ts';

export interface Prestamo {
  id: number;
  equipo: { id: number; tipo: string; numero: number };
  persona: string;
  // Las fechas de un préstamo son DATE: viajan como "AAAA-MM-DD", sin hora ni zona.
  fechaSalida: string;
  fechaPrevista: string;
  fechaDevolucion: string | null;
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
  nota: string | null;
  registrado_por: string;
  creado_en: Date;
}

// Los DATE se piden como texto (::text): convertidos a Date de JavaScript, la zona horaria
// podría correr la fecha un día.
const SELECT_PRESTAMO = `
  select p.id, e.id as equipo_id, t.nombre as tipo, e.numero, pe.nombre as persona,
         p.fecha_salida::text as fecha_salida, p.fecha_prevista::text as fecha_prevista,
         p.fecha_devolucion::text as fecha_devolucion, p.nota,
         u.nombre as registrado_por, p.creado_en
    from prestamo p
    join equipo e on e.id = p.equipo_id
    join tipo_equipo t on t.id = e.tipo_equipo_id
    join persona pe on pe.id = p.persona_id
    join usuario u on u.id = p.registrado_por`;

function aPrestamo(fila: FilaPrestamo): Prestamo {
  return {
    id: fila.id,
    equipo: { id: fila.equipo_id, tipo: fila.tipo, numero: fila.numero },
    persona: fila.persona,
    fechaSalida: fila.fecha_salida,
    fechaPrevista: fila.fecha_prevista,
    fechaDevolucion: fila.fecha_devolucion,
    nota: fila.nota,
    registradoPor: fila.registrado_por,
    creadoEn: fila.creado_en,
  };
}

const VIOLACION_UNICA = '23505';

function codigoDe(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

// Primero los abiertos, del que vence antes al que vence después; luego los devueltos, del más
// reciente al más antiguo.
export async function listarPrestamos(bd: ConsultaBd): Promise<Prestamo[]> {
  const { rows } = await bd.query<FilaPrestamo>(
    `${SELECT_PRESTAMO}
     order by (p.fecha_devolucion is not null),
              case when p.fecha_devolucion is null then p.fecha_prevista end,
              p.fecha_devolucion desc, p.id desc`,
  );
  return rows.map(aPrestamo);
}

export async function buscarPrestamo(bd: ConsultaBd, id: number): Promise<Prestamo | null> {
  const { rows } = await bd.query<FilaPrestamo>(`${SELECT_PRESTAMO} where p.id = $1`, [id]);
  return rows[0] ? aPrestamo(rows[0]) : null;
}

export type ResultadoRegistro =
  | { prestamo: Prestamo }
  | { problema: 'no-existe' }
  | { problema: 'no-disponible' }
  | { problema: 'devuelto-despues'; fecha: string };

// Registra el préstamo en UNA sola sentencia, así que es todo o nada: si el equipo no está
// disponible, no se crea la persona ni el préstamo. ConsultaBd no ofrece transacciones con
// BEGIN/COMMIT, pero PostgreSQL ejecuta cada sentencia (con todas sus partes "with") de forma
// atómica. Las partes:
//   eq:    pasa el equipo a "prestado" solo si estaba disponible y si ninguna devolución suya
//          es posterior a la salida (el historial de un equipo nunca se solapa).
//   nueva: crea la persona si no existía (su nombre es único sin distinguir mayúsculas).
//   per:   la persona recién creada o la que ya existía.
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
       nueva as (
         insert into persona (nombre) select $2::varchar where exists (select 1 from eq)
         on conflict ((lower(nombre))) do nothing
         returning id),
       per as (
         select id from nueva
         union all
         select id from persona where lower(nombre) = lower($2::varchar)
         limit 1)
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
    // El índice "un equipo, un préstamo abierto" es la última barrera.
    if (codigoDe(error) === VIOLACION_UNICA) return { problema: 'no-disponible' };
    throw error;
  }

  if (id === undefined) return diagnosticar(bd, datos);
  const prestamo = await buscarPrestamo(bd, id);
  if (!prestamo) throw new Error(`El préstamo ${id} recién creado no se encontró`);
  return { prestamo };
}

// Si no se registró, averigua por qué para responder con el mensaje correcto.
async function diagnosticar(
  bd: ConsultaBd,
  datos: DatosPrestamoNuevo,
): Promise<Exclude<ResultadoRegistro, { prestamo: Prestamo }>> {
  const { rows } = await bd.query<{ estado: string; ultima: string | null }>(
    `select e.estado,
            (select max(fecha_devolucion)::text from prestamo where equipo_id = e.id) as ultima
       from equipo e where e.id = $1`,
    [datos.equipoId],
  );
  const equipo = rows[0];
  if (!equipo) return { problema: 'no-existe' };
  if (equipo.estado === 'disponible' && equipo.ultima && equipo.ultima > datos.fechaSalida) {
    return { problema: 'devuelto-despues', fecha: equipo.ultima };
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
