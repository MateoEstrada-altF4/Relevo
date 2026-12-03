import { crearApp } from './app.ts';
import { crearPool } from './bd.ts';
import { config } from './config.ts';
import { iniciarReloj } from './revision/reloj.ts';

const pool = crearPool();
const app = crearApp({ pool });

const servidor = app.listen(config.puerto, () => {
  console.log(`Servidor de Relevo en http://localhost:${config.puerto}`);
});

// El reloj de la revisión diaria (ver revision/reloj.ts).
const pararReloj = config.revisionAutomatica ? iniciarReloj(pool) : () => {};

async function cerrar() {
  pararReloj();
  servidor.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
