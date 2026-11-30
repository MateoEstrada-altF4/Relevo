import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { pedir, RESPUESTA_INESPERADA, SIN_RESPUESTA } from '../src/api.ts';

// pedir() con un fetch falso: se reemplaza globalThis.fetch por una función que devuelve la
// respuesta que cada prueba necesita, y se restaura al terminar.
const fetchOriginal = globalThis.fetch;

function responder(cuerpo: string, estado = 200) {
  globalThis.fetch = async () => new Response(cuerpo, { status: estado });
}

afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

describe('pedir', () => {
  test('devuelve los datos de una respuesta JSON', async () => {
    responder('{"tipos":["laptop"]}');
    assert.deepEqual(await pedir('/api/equipos/tipos'), {
      ok: true,
      datos: { tipos: ['laptop'] },
    });
  });

  test('una respuesta sin cuerpo (204) da datos null', async () => {
    globalThis.fetch = async () => new Response(null, { status: 204 });
    assert.deepEqual(await pedir('/api/equipos/1', { metodo: 'DELETE' }), {
      ok: true,
      datos: null,
    });
  });

  test('un 200 con un cuerpo que no es JSON no lanza: avisa con un mensaje', async () => {
    responder('<!doctype html><html></html>');
    assert.deepEqual(await pedir('/api/auth/yo'), { ok: false, error: RESPUESTA_INESPERADA });
  });

  test('un error del servidor trae su mensaje; un 503, el genérico', async () => {
    responder('{"error":"El equipo no existe"}', 404);
    assert.deepEqual(await pedir('/api/equipos/9'), { ok: false, error: 'El equipo no existe' });
    responder('{}', 503);
    assert.deepEqual(await pedir('/api/equipos'), {
      ok: false,
      error: 'El servidor no está disponible',
    });
  });

  test('si fetch falla (sin red), no lanza: sin respuesta del servidor', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    assert.deepEqual(await pedir('/api/equipos'), { ok: false, error: SIN_RESPUESTA });
  });
});
