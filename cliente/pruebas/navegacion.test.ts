import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { inicioDe, SECCIONES } from '../src/navegacion.ts';

// A qué secciones entra cada rol y dónde empieza: sin React ni navegador.
describe('navegación por rol', () => {
  test('cada rol empieza en su pantalla', () => {
    assert.equal(inicioDe('administrador'), '/equipos');
    assert.equal(inicioDe('encargado'), '/inventario');
    assert.equal(inicioDe('usuario'), '/mis-equipos');
  });

  test('el administrador ve Equipos, Préstamos, Avisos, Cuentas, Revisión diaria y Auditoría; el encargado, Préstamos, Inventario, Avisos y Solicitudes; el usuario, Mis equipos, Disponibles, Mis solicitudes, Mis préstamos y Avisos', () => {
    const rutas = (rol: 'administrador' | 'encargado' | 'usuario') =>
      SECCIONES[rol].map((seccion) => [seccion.ruta, seccion.etiqueta]);
    assert.deepEqual(rutas('administrador'), [
      ['/equipos', 'Equipos'],
      ['/prestamos', 'Préstamos'],
      ['/avisos', 'Avisos'],
      ['/cuentas', 'Cuentas'],
      ['/revision', 'Revisión diaria'],
      ['/auditoria', 'Auditoría'],
    ]);
    assert.deepEqual(rutas('encargado'), [
      ['/prestamos', 'Préstamos'],
      ['/inventario', 'Inventario'],
      ['/avisos', 'Avisos'],
      ['/solicitudes', 'Solicitudes'],
    ]);
    assert.deepEqual(rutas('usuario'), [
      ['/mis-equipos', 'Mis equipos'],
      ['/disponibles', 'Disponibles'],
      ['/mis-solicitudes', 'Mis solicitudes'],
      ['/mis-prestamos', 'Mis préstamos'],
      ['/mis-avisos', 'Avisos'],
    ]);
  });
});
