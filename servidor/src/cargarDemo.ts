// Punto de entrada de "npm run bd:demo": carga los datos de demostración.
import { crearPool } from './bd.ts';
import { cargarDemo } from './demo.ts';

// Son datos inventados: jamás deben mezclarse con los de un servidor real.
if (process.env.NODE_ENV === 'production') {
  console.error('Los datos de demostración no se cargan con NODE_ENV=production.');
  process.exit(1);
}

const pool = crearPool();
try {
  const { equipos, prestamos, avisos } = await cargarDemo(pool);
  console.log(`Listo: ${equipos} equipos, ${prestamos} préstamos y ${avisos} avisos.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
