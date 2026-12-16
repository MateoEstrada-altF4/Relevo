import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { crearApp } from '../src/app.ts';

// Lo que repiten las pruebas que levantan la aplicación sobre una base: servirla en un puerto
// libre, entrar con una cuenta y hacer peticiones JSON con su cookie.
const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };

export interface Cliente {
  url: string;
  cerrar(): void;
  // Inicia sesión y devuelve la cookie lista para `pedir`.
  entrar(email: string, password: string): Promise<string>;
  // `T` es la forma que la prueba espera del cuerpo de la respuesta (null si viene vacío).
  pedir<T = Record<string, unknown>>(
    metodo: string,
    ruta: string,
    opciones?: { cookie?: string; cuerpo?: unknown },
  ): Promise<{ estado: number; cuerpo: T }>;
}

export async function servir(pool: pg.Pool): Promise<Cliente> {
  const app = crearApp({ pool, limiteLogin: LIMITE_ALTO });
  let servidor!: Server;
  const url = await new Promise<string>((resolve) => {
    servidor = app.listen(0, () => {
      resolve(`http://localhost:${(servidor.address() as AddressInfo).port}`);
    });
  });
  return {
    url,
    cerrar: () => servidor.close(),
    async entrar(email, password) {
      const r = await fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(r.status, 200);
      return (r.headers.getSetCookie()[0] ?? '').split(';')[0];
    },
    async pedir<T>(
      metodo: string,
      ruta: string,
      { cookie, cuerpo } = {} as { cookie?: string; cuerpo?: unknown },
    ) {
      const r = await fetch(`${url}${ruta}`, {
        method: metodo,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      });
      const texto = await r.text();
      return { estado: r.status, cuerpo: (texto ? JSON.parse(texto) : null) as T };
    },
  };
}
