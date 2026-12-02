import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { alVencerLaSesion, pedir, RESPUESTA_INESPERADA, SIN_RESPUESTA } from '../src/api.ts';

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
    assert.deepEqual(await pedir('/api/auth/yo'), {
      ok: false,
      error: RESPUESTA_INESPERADA,
      estado: 0,
    });
  });

  test('un error del servidor trae su mensaje; un 503, el genérico', async () => {
    responder('{"error":"El equipo no existe"}', 404);
    assert.deepEqual(await pedir('/api/equipos/9'), {
      ok: false,
      error: 'El equipo no existe',
      estado: 404,
      cuerpo: { error: 'El equipo no existe' },
    });
    responder('{}', 503);
    assert.deepEqual(await pedir('/api/equipos'), {
      ok: false,
      error: 'El servidor no está disponible',
      estado: 503,
    });
  });

  test('si fetch falla (sin red), no lanza: sin respuesta del servidor', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    assert.deepEqual(await pedir('/api/equipos'), { ok: false, error: SIN_RESPUESTA, estado: 0 });
  });

  test('un error con cuerpo JSON lo deja pasar en "cuerpo"', async () => {
    responder('{"error":"El equipo ya no está disponible","conflicto":{"prestamoId":7}}', 409);
    assert.deepEqual(await pedir('/api/prestamos', { metodo: 'POST', cuerpo: {} }), {
      ok: false,
      error: 'El equipo ya no está disponible',
      estado: 409,
      cuerpo: { error: 'El equipo ya no está disponible', conflicto: { prestamoId: 7 } },
    });
  });
});

describe('sesión vencida', () => {
  const SIN_SESION = '{"error":"Inicia sesión para continuar","codigo":"SIN_SESION"}';

  test('un 401 con el código SIN_SESION avisa, y pedir sigue devolviendo el error', async () => {
    let avisos = 0;
    const dejar = alVencerLaSesion(() => avisos++);
    responder(SIN_SESION, 401);
    assert.deepEqual(await pedir('/api/equipos'), {
      ok: false,
      error: 'Inicia sesión para continuar',
      estado: 401,
      cuerpo: { error: 'Inicia sesión para continuar', codigo: 'SIN_SESION' },
    });
    assert.equal(avisos, 1);
    dejar();
  });

  test('un 401 sin ese código (contraseña incorrecta) no avisa', async () => {
    let avisos = 0;
    const dejar = alVencerLaSesion(() => avisos++);
    responder('{"error":"Correo o contraseña incorrectos"}', 401);
    await pedir('/api/auth/login', { metodo: 'POST', cuerpo: {} });
    responder('{"error":"La contraseña actual es incorrecta"}', 401);
    await pedir('/api/auth/cambiar-password', { metodo: 'POST', cuerpo: {} });
    assert.equal(avisos, 0);
    dejar();
  });

  test('después de dejar de escuchar ya no avisa', async () => {
    let avisos = 0;
    const dejar = alVencerLaSesion(() => avisos++);
    dejar();
    responder(SIN_SESION, 401);
    await pedir('/api/equipos');
    assert.equal(avisos, 0);
  });
});
