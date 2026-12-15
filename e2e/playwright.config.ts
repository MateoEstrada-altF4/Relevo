import { defineConfig } from '@playwright/test';

// Pruebas de extremo a extremo: un navegador de verdad recorre las pantallas del cliente YA
// COMPILADO (npm run build), que habla con el servidor real y su base PostgreSQL. Lo que no
// atrapan las pruebas de cada capa (que un botón exista, que la pantalla llame a la ruta
// correcta, que el servidor entienda lo que manda el cliente) lo atrapan estas.
//
// Qué hace falta antes de correrlas (npm run e2e en la raíz):
//   1. La base con el esquema cargado y sus variables PG* (las mismas que usa el servidor).
//   2. El cliente compilado: npm run build.
//   3. SEMILLA_PASSWORD_ADMINISTRADOR, _ENCARGADO y _USUARIO: con ellas se crean las cuentas de
//      prueba y con ellas inician sesión las pruebas.
// Puertos propios (no el 3000 ni el 5173 del desarrollo) para no chocar con un servidor abierto.

const PUERTO_SERVIDOR = 3200;
const PUERTO_CLIENTE = 4173;
const enCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './pruebas',
  globalSetup: './preparar.ts',
  // Un solo trabajador, en orden: todas las pruebas comparten una base, y cada una crea sus
  // propios equipos, pero así un fallo es más fácil de entender.
  fullyParallel: false,
  workers: 1,
  // En el CI se repite una vez una prueba fallida: si pasa, era un tropiezo del entorno (y queda
  // anotado como "flaky" en el reporte); si vuelve a fallar, es real.
  retries: enCI ? 1 : 0,
  forbidOnly: enCI,
  reporter: enCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PUERTO_CLIENTE}`,
    locale: 'es-GT',
    // La traza (pasos, capturas y red) se guarda solo cuando algo falla.
    trace: 'retain-on-failure',
    // En el CI se usa el Chromium que baja Playwright. En un equipo que ya tiene Chrome se puede
    // usar ese con E2E_CANAL=chrome, sin descargar nada.
    channel: process.env.E2E_CANAL || undefined,
  },
  webServer: [
    {
      command: 'node --experimental-transform-types --env-file-if-exists=../.env src/index.ts',
      cwd: '../servidor',
      // Sin la revisión automática: ningún aviso nace solo mientras las pruebas los provocan.
      env: { PUERTO: String(PUERTO_SERVIDOR), REVISION_AUTOMATICA: 'no' },
      url: `http://localhost:${PUERTO_SERVIDOR}/api/salud`,
      reuseExistingServer: !enCI,
      timeout: 30_000,
    },
    {
      // "vite preview" sirve el cliente compilado (cliente/dist) y manda /api al servidor de
      // arriba, igual que el servidor de desarrollo.
      command: `npx vite preview --port ${PUERTO_CLIENTE} --strictPort`,
      cwd: '../cliente',
      env: { PUERTO: String(PUERTO_SERVIDOR) },
      url: `http://localhost:${PUERTO_CLIENTE}`,
      reuseExistingServer: !enCI,
      timeout: 30_000,
    },
  ],
});
