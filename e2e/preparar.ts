import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Se ejecuta una vez antes de todas las pruebas: crea (o actualiza) las tres cuentas de prueba
// con el mismo script de siempre ("npm run bd:semilla"), así las pruebas no dependen de que
// alguien las haya creado a mano. Las contraseñas salen de las variables SEMILLA_PASSWORD_*.
export default function preparar() {
  const faltan = ['ADMINISTRADOR', 'ENCARGADO', 'USUARIO']
    .map((rol) => `SEMILLA_PASSWORD_${rol}`)
    .filter((variable) => !process.env[variable]);
  if (faltan.length > 0) {
    throw new Error(`Define estas variables para correr las pruebas e2e: ${faltan.join(', ')}`);
  }
  const sembrar = fileURLToPath(new URL('../servidor/src/sembrar.ts', import.meta.url));
  execFileSync(process.execPath, ['--experimental-transform-types', sembrar], {
    stdio: 'inherit',
    env: process.env,
  });
}
