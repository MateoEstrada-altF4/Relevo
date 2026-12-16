import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  validarAprobacion,
  validarConsulta,
  validarPagina,
  validarRechazo,
  validarSolicitudNueva,
} from '../../src/solicitudes/validacion.ts';

const HOY = '2026-12-15';
const equipo = {
  tipo: 'equipo',
  equipoId: 4,
  fechaDesde: '2026-12-15',
  fechaHasta: '2026-12-20',
  motivo: '  Para la clase  ',
};

describe('validación de solicitudes', () => {
  test('equipo: acepta lo válido y recorta el motivo', () => {
    assert.deepEqual(validarSolicitudNueva(equipo, HOY), {
      datos: { ...equipo, motivo: 'Para la clase' },
    });
  });

  test('equipo: da un día de margen por la zona horaria y no más', () => {
    assert.ok('datos' in validarSolicitudNueva({ ...equipo, fechaDesde: '2026-12-14' }, HOY));
    assert.deepEqual(validarSolicitudNueva({ ...equipo, fechaDesde: '2026-12-13' }, HOY), {
      error: 'La fecha inicial no puede ser anterior a hoy',
    });
  });

  test('equipo: la fecha final debe ser posterior a la inicial', () => {
    for (const fechaHasta of ['2026-12-15', '2026-12-14']) {
      assert.deepEqual(validarSolicitudNueva({ ...equipo, fechaHasta }, HOY), {
        error: 'La fecha final debe ser posterior a la inicial',
      });
    }
  });

  test('mas_tiempo: no pide fecha inicial y trae el préstamo', () => {
    const cuerpo = { tipo: 'mas_tiempo', prestamoId: 9, fechaHasta: '2026-12-30', motivo: 'Más' };
    assert.deepEqual(validarSolicitudNueva(cuerpo, HOY), { datos: cuerpo });
    // Una fecha absurda es 400, no un fallo de la base (0000-01-01 la rechaza PostgreSQL).
    assert.deepEqual(validarSolicitudNueva({ ...cuerpo, fechaHasta: '0000-01-01' }, HOY), {
      error: 'La fecha nueva no puede ser anterior a hoy',
    });
    assert.deepEqual(validarSolicitudNueva({ ...cuerpo, prestamoId: 0 }, HOY), {
      error: 'Elige un préstamo',
    });
  });

  test('rechaza el tipo, los ids, las fechas y el motivo mal escritos', () => {
    const mal = (cambio: object) => validarSolicitudNueva({ ...equipo, ...cambio }, HOY);
    assert.deepEqual(mal({ tipo: 'regalo' }), { error: 'El tipo debe ser equipo o mas_tiempo' });
    assert.deepEqual(mal({ equipoId: 1.5 }), { error: 'Elige un equipo' });
    assert.deepEqual(mal({ equipoId: 3_000_000_000 }), { error: 'Elige un equipo' });
    assert.deepEqual(mal({ fechaHasta: '20/12/2026' }), {
      error: 'Las fechas deben ser AAAA-MM-DD',
    });
    assert.deepEqual(mal({ motivo: '' }), { error: 'Escribe para qué lo necesitas' });
    assert.deepEqual(mal({ motivo: 'x'.repeat(501) }), {
      error: 'El motivo no puede pasar de 500 caracteres',
    });
    assert.deepEqual(validarSolicitudNueva(null, HOY), {
      error: 'El tipo debe ser equipo o mas_tiempo',
    });
  });

  test('aprobar: la respuesta es opcional; rechazar la exige', () => {
    assert.deepEqual(validarAprobacion({}), { datos: { respuesta: null } });
    assert.deepEqual(validarAprobacion({ respuesta: '  ' }), { datos: { respuesta: null } });
    assert.deepEqual(validarAprobacion({ respuesta: ' Listo ' }), {
      datos: { respuesta: 'Listo' },
    });
    assert.deepEqual(validarRechazo({ respuesta: ' No hay ' }), { datos: { respuesta: 'No hay' } });
    assert.deepEqual(validarRechazo({}), { error: 'Escribe la razón del rechazo' });
    assert.deepEqual(validarRechazo({ respuesta: '   ' }), {
      error: 'Escribe la razón del rechazo',
    });
  });

  test('la consulta: estado y página opcionales', () => {
    assert.deepEqual(validarConsulta({}), { datos: { pagina: 1 } });
    assert.deepEqual(validarConsulta({ estado: 'aprobada', pagina: '3' }), {
      datos: { estado: 'aprobada', pagina: 3 },
    });
    assert.deepEqual(validarConsulta({ estado: 'todas' }), {
      error: 'El estado debe ser en_revision, aprobada, rechazada',
    });
    assert.deepEqual(validarConsulta({ pagina: '0' }), {
      error: 'La página debe ser un número entero desde 1',
    });
    assert.deepEqual(validarPagina({ pagina: '2' }), { datos: { pagina: 2 } });
    assert.deepEqual(validarPagina({ pagina: '-1' }), {
      error: 'La página debe ser un número entero desde 1',
    });
  });
});
