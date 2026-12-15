import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { config } from '../src/config.ts';
import { crearPool } from '../src/bd.ts';

// Un esquema de PostgreSQL SOLO para una prueba: las mismas tablas que `relevo`, vacías (salvo los
// catálogos y la fila de configuración que crea el propio script), con su propio pool.
//
// Para qué: hay reglas que miran TODA una tabla (nunca quedarse sin administrador activo) y datos
// con una sola fila que comparten todos (la hora de la revisión diaria). Probarlas en el esquema
// compartido sería imposible o rompería a las demás pruebas, que corren en paralelo sobre la misma
// base. Aquí cada prueba es dueña de todo lo que ve, y al terminar se borra el esquema entero.
const ESQUEMA_ORIGINAL = new URL('../../Relevo-db/sql/01-esquema.sql', import.meta.url);

export interface EsquemaAislado {
  pool: pg.Pool;
  nombre: string;
  borrar(): Promise<void>;
}

export async function crearEsquemaAislado(): Promise<EsquemaAislado> {
  const nombre = `relevo_prueba_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  // El script nombra el esquema en tres sitios; son los únicos que se cambian.
  const sql = (await readFile(ESQUEMA_ORIGINAL, 'utf8'))
    .replace('CREATE SCHEMA IF NOT EXISTS relevo;', `CREATE SCHEMA ${nombre};`)
    .replace('COMMENT ON SCHEMA relevo IS', `COMMENT ON SCHEMA ${nombre} IS`)
    .replace('SET LOCAL search_path TO relevo;', `SET LOCAL search_path TO ${nombre};`);
  if (!sql.includes(`CREATE SCHEMA ${nombre};`) || !sql.includes(`TO ${nombre};`)) {
    throw new Error('El esquema de la base cambió de forma: actualiza esquemaAislado.ts');
  }

  const instalador = crearPool();
  try {
    await instalador.query(sql);
  } finally {
    await instalador.end();
  }
  const pool = crearPool({
    ...config.bd,
    options: `-c search_path=${nombre} -c timezone=UTC`,
  });
  return {
    pool,
    nombre,
    async borrar() {
      await pool.end();
      const limpiador = crearPool();
      try {
        await limpiador.query(`DROP SCHEMA ${nombre} CASCADE`);
      } finally {
        await limpiador.end();
      }
    },
  };
}
