import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pantallaPara } from '../src/pantalla.ts';
import { sesionTrasVencer } from '../src/useSesion.ts';
import type { Rol, Sesion } from '../src/useSesion.ts';

// Qué pantalla corresponde a cada sesión, con sesiones sueltas: sin React ni servidor.
function activa(rol: Rol, debeCambiarPassword = false): Sesion {
  return {
    estado: 'activa',
    usuario: { id: 1, nombre: 'Prueba', email: 'prueba@relevo.test', rol },
    debeCambiarPassword,
  };
}

describe('pantallaPara', () => {
  test('sin sesión decidida todavía, cargando; sin sesión, el login', () => {
    assert.equal(pantallaPara({ estado: 'cargando' }).nombre, 'cargando');
    assert.equal(pantallaPara({ estado: 'sin-sesion' }).nombre, 'login');
  });

  test('cada rol tiene su pantalla', () => {
    assert.equal(pantallaPara(activa('administrador')).nombre, 'equipos');
    assert.equal(pantallaPara(activa('encargado')).nombre, 'inventario');
    assert.equal(pantallaPara(activa('usuario')).nombre, 'estado');
  });

  test('las pantallas con sesión traen su usuario, para dibujarse sin volver a preguntar', () => {
    const sesion = activa('encargado');
    assert.deepEqual(pantallaPara(sesion), {
      nombre: 'inventario',
      usuario: { id: 1, nombre: 'Prueba', email: 'prueba@relevo.test', rol: 'encargado' },
    });
  });

  test('con contraseña temporal, el cambio va primero, sea cual sea el rol', () => {
    for (const rol of ['administrador', 'encargado', 'usuario'] as const) {
      assert.equal(pantallaPara(activa(rol, true)).nombre, 'cambiar-password', rol);
    }
  });
});

describe('sesión vencida', () => {
  test('una sesión activa que vence pasa al login con el aviso', () => {
    const vencida = sesionTrasVencer(activa('administrador'));
    assert.deepEqual(vencida, { estado: 'sin-sesion', vencida: true });
    assert.deepEqual(pantallaPara(vencida), { nombre: 'login', vencida: true });
  });

  test('sin sesión activa no hay nada que vencer: el estado no cambia', () => {
    // Al abrir la página sin cookie, /api/auth/yo responde 401: eso no es una sesión vencida.
    for (const sesion of [{ estado: 'cargando' }, { estado: 'sin-sesion' }] as const) {
      assert.equal(sesionTrasVencer(sesion), sesion);
    }
  });

  test('el login normal no muestra el aviso', () => {
    assert.deepEqual(pantallaPara({ estado: 'sin-sesion' }), { nombre: 'login', vencida: false });
  });
});
