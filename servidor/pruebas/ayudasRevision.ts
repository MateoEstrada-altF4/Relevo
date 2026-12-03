import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { crearEquipo } from '../src/equipos/datos.ts';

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

  function crearEquipoDePrueba(proximo?: string) {
    return crearEquipo(pool, {
      tipo: 'laptop',
      numeroSerie: `${prefijos.serie}${randomUUID().slice(0, 8)}`,
      proximoMantenimiento: proximo,
    });
  }

  async function nuevoEquipo(
    datos: { proximo?: string; estado?: 'prestado' | 'en_mantenimiento' | 'de_baja' } = {},
  ): Promise<number> {
    // El número de equipo se asigna solo (el mayor + 1) y crearEquipo reintenta UNA vez si otra
    // alta simultánea eligió el mismo. Estas pruebas crean muchos equipos a la vez que otros
    // archivos, así que aquí se insiste unas veces más antes de rendirse.
    let resultado = await crearEquipoDePrueba(datos.proximo);
    for (let intento = 0; intento < 5 && 'problema' in resultado; intento++) {
      if (resultado.problema !== 'numero') break;
      resultado = await crearEquipoDePrueba(datos.proximo);
    }
    assert.ok('equipo' in resultado, JSON.stringify(resultado));
    const id = resultado.equipo.id;
    if (datos.estado === 'de_baja') {
      await pool.query(
        `update equipo set estado = 'de_baja', dado_de_baja_en = now() where id = $1`,
        [id],
      );
    } else if (datos.estado) {
      await pool.query(`update equipo set estado = $2 where id = $1`, [id, datos.estado]);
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
