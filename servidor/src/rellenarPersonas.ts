// Punto de entrada de "npm run bd:personas": script ÚNICO de relleno. Las cuentas con rol Usuario
// que se crearon antes de que el servidor creara su persona (ver crearUsuario) no tienen la fila
// de `persona` ligada a su cuenta, y sin ella no pueden pedir equipos ni ver sus préstamos. Esto
// la crea o la vincula (si ya había una persona con ese nombre y sin cuenta). Repetirlo no hace
// nada. Sirve también en producción, a diferencia de la semilla.
import { rellenarPersonasDeUsuarios } from './auth/usuarios.ts';
import { crearPool } from './bd.ts';

const pool = crearPool();
try {
  const { vinculadas, conflictos } = await rellenarPersonasDeUsuarios(pool);
  console.log(`Listo: ${vinculadas} cuentas de Usuario con su persona creada o vinculada.`);
  if (conflictos.length > 0) {
    console.warn(
      'Estas cuentas NO se pudieron arreglar: ya existe una persona con su nombre ligada a otra ' +
        'cuenta (o hay dos cuentas con el mismo nombre). Cámbiales el nombre o resuélvelo a mano:',
    );
    for (const nombre of conflictos) console.warn(`  ${nombre}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
