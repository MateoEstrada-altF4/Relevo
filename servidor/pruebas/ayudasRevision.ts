import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { crearEquipo } from '../src/equipos/datos.ts';
import type { EstadoEquipo } from '../src/equipos/modelo.ts';

// El tipo de los equipos de estas pruebas.
export const TIPO_DE_PRUEBA = 'laptop';

// Estas pruebas NO usan el número automático (el mayor + 1): corren en paralelo con otros archivos
// que también crean equipos, y si dos altas coinciden en el mismo número automático, a quien le toca
// el choque ve un error que no es suyo. Cada equipo lleva un número al azar de una banda alta
// (5 000 000 a 8 999 999) que ningún otro archivo de prueba usa.
function numeroAlAzar(): number {
  return 5_000_000 + Math.floor(Math.random() * 4_000_000);
}

interface Prefijos {
  // Prefijo del número de serie de los equipos de prueba, para poder borrarlos.
  serie: string;
  // Prefijo del nombre de las personas de prueba.
  persona: string;
}

// Los datos que necesitan las pruebas de la revisión diaria y de los avisos: equipos y préstamos
// con fechas relativas a «hoy». Ese «hoy» es el de la propia revisión (la fecha en la zona de la
// tabla configuracion), así las fechas de las pruebas coinciden con las suyas a cualquier hora.
export async function crearAyudasRevision(pool: pg.Pool, usuarioId: number, prefijos: Prefijos) {
  const { rows } = await pool.query<{ hoy: string }>(
    `select (now() at time zone zona_horaria)::date::text as hoy from configuracion`,
  );
  const hoy = rows[0].hoy;
  // Los préstamos que se crearon: la prueba los borra al terminar.
  const prestamos: number[] = [];

  // La fecha de hoy más (o menos) unos días, en texto AAAA-MM-DD.
  async function dia(desdeHoy: number): Promise<string> {
    const { rows: fila } = await pool.query<{ d: string }>(
      `select ($1::date + $2::int)::text as d`,
      [hoy, desdeHoy],
    );
    return fila[0].d;
  }

  function crearEquipoDePrueba(proximo?: string, ultimo?: string, frecuencia?: number) {
    return crearEquipo(pool, {
      tipo: TIPO_DE_PRUEBA,
      numero: numeroAlAzar(),
      numeroSerie: `${prefijos.serie}${randomUUID().slice(0, 8)}`,
      proximoMantenimiento: proximo,
      ultimoMantenimiento: ultimo,
      frecuenciaMantenimientoMeses: frecuencia,
    });
  }

  async function nuevoEquipo(
    datos: {
      proximo?: string;
      ultimo?: string;
      frecuencia?: number;
      estado?: Exclude<EstadoEquipo, 'disponible'>;
    } = {},
  ): Promise<number> {
    // Si el número al azar ya existe (casi imposible), se prueba con otro.
    //
    // Si el equipo ha de quedar en un estado que NO es «disponible», se crea sin el próximo
    // mantenimiento y estado y fecha se fijan juntos en un solo update. Si no, durante un instante
    // sería un equipo disponible con el mantenimiento vencido, y la revisión de otro archivo de
    // prueba (que mira toda la base) le crearía un aviso que esta prueba no espera.
    const conEstado = datos.estado !== undefined;
    const proximoAlCrear = conEstado ? undefined : datos.proximo;
    const ultimoAlCrear = conEstado ? undefined : datos.ultimo;
    let resultado = await crearEquipoDePrueba(proximoAlCrear, ultimoAlCrear, datos.frecuencia);
    for (let intento = 0; intento < 5 && 'problema' in resultado; intento++) {
      if (resultado.problema !== 'numero') break;
      resultado = await crearEquipoDePrueba(proximoAlCrear, ultimoAlCrear, datos.frecuencia);
    }
    assert.ok('equipo' in resultado, JSON.stringify(resultado));
    const id = resultado.equipo.id;
    if (datos.estado) {
      await pool.query(
        `update equipo
            set estado = $2::text,
                dado_de_baja_en = case when $2::text = 'de_baja' then now() end,
                proximo_mantenimiento = $3::date
          where id = $1`,
        [id, datos.estado, datos.proximo],
      );
    }
    return id;
  }

  async function nuevoPrestamo(
    equipoId: number,
    fechas: { salida: string; prevista: string; devuelto?: string },
  ): Promise<number> {
    const persona = await pool.query<{ id: number }>(
      `insert into persona (nombre) values ($1) returning id`,
      [`${prefijos.persona}${randomUUID().slice(0, 8)}`],
    );
    const { rows: fila } = await pool.query<{ id: number }>(
      `insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista,
                             fecha_devolucion, devolucion_registrada_por)
       values ($1, $2, $3, $4::date, $5::date, $6::date,
               case when $6::date is null then null else $3::int end)
       returning id`,
      [equipoId, persona.rows[0].id, usuarioId, fechas.salida, fechas.prevista, fechas.devuelto],
    );
    prestamos.push(fila[0].id);
    return fila[0].id;
  }

  // Un préstamo vencido: salió hace 10 días y debía volver `hace` días atrás (3 por defecto).
  async function prestamoVencido(hace = 3): Promise<{ equipoId: number; prestamoId: number }> {
    const equipoId = await nuevoEquipo();
    const prestamoId = await nuevoPrestamo(equipoId, {
      salida: await dia(-10),
      prevista: await dia(-hace),
    });
    return { equipoId, prestamoId };
  }

  return { hoy, dia, nuevoEquipo, nuevoPrestamo, prestamoVencido, prestamos };
}

// Borra al terminar las corridas que creó una prueba, y los avisos que esas corridas dejaron.
//
// La revisión mira TODA la base, así que una corrida de prueba también crea avisos de préstamos y
// equipos que no son de la prueba (datos de desarrollo, o filas de otro archivo de prueba que corre
// a la vez). Los avisos de datos de desarrollo se borran: esos datos no son de la prueba y no deben
// quedar con avisos suyos. Los avisos de filas de OTRO archivo de prueba (equipos cuyo número de
// serie empieza por «prueba-») NO se tocan: ese archivo puede estar usándolos justo ahora, y
// desaparecen solos cuando él borra su préstamo o su equipo. Una corrida que aún conserva avisos de
// esas filas se queda (la base no deja borrarla).
export async function borrarCorridasDePrueba(pool: pg.Pool, ids: number[]): Promise<void> {
  let ejecuciones = [...ids];
  await pool.query(
    `delete from aviso a
      where a.ejecucion_id = any($1::int[])
        and not exists (
          select 1 from equipo e
           where e.id = coalesce(a.equipo_id, (select p.equipo_id from prestamo p where p.id = a.prestamo_id))
             and e.numero_serie like 'prueba-%')`,
    [ejecuciones],
  );
  // Las corridas que aún guardan avisos de filas de otro archivo de prueba se reintentan: ese otro
  // archivo las borra al terminar y los avisos caen con ellas. Se espera hasta 30 s (la suite no
  // dura más por esto: la marca el archivo más lento); pasado eso, la corrida se queda.
  const limite = Date.now() + 30_000;
  for (;;) {
    const { rows } = await pool.query<{ id: number }>(
      `delete from ejecucion_revision e
        where e.id = any($1::int[])
          and not exists (select 1 from aviso a where a.ejecucion_id = e.id)
        returning e.id`,
      [ejecuciones],
    );
    ejecuciones = ejecuciones.filter((id) => !rows.some((fila) => fila.id === id));
    if (ejecuciones.length === 0 || Date.now() > limite) return;
    await new Promise((resolver) => setTimeout(resolver, 500));
  }
}
