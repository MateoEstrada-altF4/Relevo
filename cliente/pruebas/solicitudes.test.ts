import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  avisoDeAprobada,
  avisoDeRechazada,
  codigoDeError,
  conteosDeFiltros,
  cuerpoMasTiempo,
  cuerpoSolicitudEquipo,
  esMarcaEnviada,
  falloAlResponder,
  fechasDeMiSolicitud,
  fraseDeEnviada,
  fraseDeMiSolicitud,
  marcaDeEnviada,
  minimoDeHasta,
  parametrosDeVistaSolicitudes,
  pedidoDeLaBandeja,
  prestamoDeAprobada,
  problemaDeMasTiempo,
  problemaDeRechazo,
  problemaDeSolicitudEquipo,
  rangoDeFechas,
  textoContadorSolicitudes,
  urlSolicitudes,
  vistaSolicitudesDesdeUrl,
} from '../src/solicitudes.ts';
import type { DatosSolicitudEquipo, Solicitud } from '../src/solicitudes.ts';

// Las pantallas de solicitudes, con valores sueltos y sin React ni servidor. «Hoy» siempre se pasa.
const HOY = '2026-11-06';

function solicitud(cambios: Partial<Solicitud> = {}): Solicitud {
  return {
    id: 5,
    tipo: 'equipo',
    estado: 'en_revision',
    persona: { id: 1, nombre: 'Ana Pérez' },
    equipo: { id: 2, tipo: 'monitor', numero: 2 },
    prestamo: null,
    fechaDesde: '2026-11-09',
    fechaHasta: '2026-11-12',
    motivo: 'Presentación con clientes',
    respuesta: null,
    respondidaPor: null,
    respondidaEn: null,
    creadoEn: '2026-11-06T15:00:00.000Z',
    ...cambios,
  };
}

const masTiempo = (cambios: Partial<Solicitud> = {}) =>
  solicitud({
    tipo: 'mas_tiempo',
    equipo: { id: 3, tipo: 'laptop', numero: 12 },
    prestamo: { id: 47, fechaPrevista: '2026-11-13' },
    fechaDesde: null,
    fechaHasta: '2026-11-20',
    motivo: 'La presentación se movió',
    ...cambios,
  });

describe('la vista de la lista', () => {
  test('lee el filtro y la página de la dirección, y lo que no se entiende vuelve al valor por defecto', () => {
    const leer = (texto: string, defecto: 'todas' | 'en_revision' = 'todas') =>
      vistaSolicitudesDesdeUrl(new URLSearchParams(texto), defecto);
    assert.deepEqual(leer(''), { filtro: 'todas', pagina: 1 });
    assert.deepEqual(leer('', 'en_revision'), { filtro: 'en_revision', pagina: 1 });
    assert.deepEqual(leer('estado=aprobadas&pagina=3'), { filtro: 'aprobadas', pagina: 3 });
    assert.deepEqual(leer('estado=otra&pagina=0'), { filtro: 'todas', pagina: 1 });
    assert.deepEqual(leer('estado=rechazadas&pagina=-2'), { filtro: 'rechazadas', pagina: 1 });
    assert.deepEqual(leer('pagina=abc', 'en_revision'), { filtro: 'en_revision', pagina: 1 });
  });

  test('la dirección no escribe lo que es el valor por defecto de la pantalla', () => {
    const texto = (
      filtro: 'todas' | 'en_revision' | 'aprobadas',
      pagina: number,
      defecto = 'todas',
    ) =>
      parametrosDeVistaSolicitudes(
        { filtro, pagina },
        defecto as 'todas' | 'en_revision',
      ).toString();
    assert.equal(texto('todas', 1), '');
    assert.equal(texto('aprobadas', 1), 'estado=aprobadas');
    assert.equal(texto('aprobadas', 2), 'estado=aprobadas&pagina=2');
    assert.equal(texto('en_revision', 1, 'en_revision'), '');
    assert.equal(texto('todas', 1, 'en_revision'), 'estado=todas');
  });

  test('pide al servidor el estado que corresponde a cada filtro', () => {
    assert.equal(urlSolicitudes({ filtro: 'todas', pagina: 1 }), '/api/solicitudes?pagina=1');
    assert.equal(
      urlSolicitudes({ filtro: 'en_revision', pagina: 2 }),
      '/api/solicitudes?estado=en_revision&pagina=2',
    );
    assert.equal(
      urlSolicitudes({ filtro: 'aprobadas', pagina: 1 }),
      '/api/solicitudes?estado=aprobada&pagina=1',
    );
    assert.equal(
      urlSolicitudes({ filtro: 'rechazadas', pagina: 1 }),
      '/api/solicitudes?estado=rechazada&pagina=1',
    );
  });

  test('los números de las pastillas suman todas las solicitudes', () => {
    assert.deepEqual(conteosDeFiltros({ enRevision: 1, aprobadas: 2, rechazadas: 3 }), {
      todas: 6,
      en_revision: 1,
      aprobadas: 2,
      rechazadas: 3,
    });
  });

  test('el contador de la barra dice cuántas esperan respuesta, y nada si no hay', () => {
    assert.equal(textoContadorSolicitudes(0), 'Solicitudes');
    assert.equal(textoContadorSolicitudes(3), 'Solicitudes, 3 en revisión');
  });
});

describe('los textos de las solicitudes', () => {
  test('un rango de fechas junta el mes cuando es el mismo', () => {
    assert.equal(rangoDeFechas('2026-11-09', '2026-11-12'), '9 al 12 nov 2026');
    assert.equal(rangoDeFechas('2026-11-09', '2026-11-12', false), '9 al 12 nov');
    assert.equal(rangoDeFechas('2026-10-28', '2026-11-02'), '28 oct al 2 nov 2026');
    assert.equal(rangoDeFechas('2026-12-30', '2027-01-02'), '30 dic 2026 al 2 ene 2027');
  });

  test('«Mis solicitudes» dice las fechas y en qué quedó cada una', () => {
    assert.equal(fechasDeMiSolicitud(solicitud()), '9 al 12 nov 2026');
    assert.equal(fechasDeMiSolicitud(masTiempo()), 'Devolverlo el 20 nov 2026');
    assert.equal(fraseDeMiSolicitud(solicitud()), 'El encargado la está revisando.');
    assert.equal(
      fraseDeMiSolicitud(solicitud({ estado: 'aprobada', respondidaPor: 'Carlos Méndez' })),
      'Aprobada por Carlos Méndez.',
    );
    assert.equal(
      fraseDeMiSolicitud(
        solicitud({
          estado: 'aprobada',
          respondidaPor: 'Carlos Méndez',
          respuesta: 'Pasa a las 9.',
        }),
      ),
      'Aprobada por Carlos Méndez. Pasa a las 9.',
    );
    assert.equal(
      fraseDeMiSolicitud(solicitud({ estado: 'rechazada', respuesta: 'Ya estaba prestada' })),
      'Ya estaba prestada',
    );
  });

  test('la bandeja del encargado dice qué pide cada persona', () => {
    assert.equal(pedidoDeLaBandeja(solicitud()), 'Del 9 al 12 nov. Presentación con clientes');
    assert.equal(
      pedidoDeLaBandeja(masTiempo()),
      'Pide devolverlo el 20 nov en vez del 13 nov. La presentación se movió',
    );
    // Ya respondida, el vencimiento pudo cambiar: no se compara con él.
    assert.equal(
      pedidoDeLaBandeja(masTiempo({ estado: 'aprobada' })),
      'Pidió devolverlo el 20 nov. La presentación se movió',
    );
  });

  test('los avisos tras responder nombran a la persona, el equipo y qué pasó', () => {
    assert.equal(
      avisoDeAprobada(solicitud()),
      'Aprobaste Monitor 02 para Ana Pérez: ya es un préstamo.',
    );
    assert.equal(
      avisoDeAprobada(masTiempo()),
      'Aprobaste más tiempo para Laptop 12 (Ana Pérez): vence el 20 nov 2026.',
    );
    assert.equal(
      avisoDeRechazada(solicitud()),
      'Rechazaste la solicitud de Ana Pérez (Monitor 02).',
    );
  });

  test('el préstamo de una solicitud aprobada es el creado o, si no hay, el alargado', () => {
    assert.equal(prestamoDeAprobada(solicitud(), 91), 91);
    assert.equal(prestamoDeAprobada(masTiempo(), null), 47);
    assert.equal(prestamoDeAprobada(solicitud(), null), null);
  });
});

describe('pedir un equipo', () => {
  const datos: DatosSolicitudEquipo = {
    equipoId: 2,
    desde: '2026-11-09',
    hasta: '2026-11-12',
    motivo: 'Una demo',
  };

  test('un formulario correcto no tiene problemas', () => {
    assert.equal(problemaDeSolicitudEquipo(datos, HOY), null);
    // Hoy mismo vale.
    assert.equal(problemaDeSolicitudEquipo({ ...datos, desde: HOY }, HOY), null);
  });

  test('marca el primer problema con los mismos textos del servidor', () => {
    const problema = (cambios: Partial<DatosSolicitudEquipo>) =>
      problemaDeSolicitudEquipo({ ...datos, ...cambios }, HOY);
    assert.equal(problema({ equipoId: null }), 'Elige un equipo');
    assert.equal(problema({ desde: '' }), 'Escribe las dos fechas');
    assert.equal(problema({ desde: '2026-11-05' }), 'La fecha inicial no puede ser anterior a hoy');
    assert.equal(
      problema({ hasta: '2026-11-09' }),
      'La fecha final debe ser posterior a la inicial',
    );
    assert.equal(
      problema({ hasta: '2026-11-08' }),
      'La fecha final debe ser posterior a la inicial',
    );
    assert.equal(problema({ motivo: '   ' }), 'Escribe para qué lo necesitas');
    assert.equal(
      problema({ motivo: 'x'.repeat(501) }),
      'El motivo no puede pasar de 500 caracteres',
    );
  });

  test('el cuerpo lleva el tipo y recorta el motivo', () => {
    assert.deepEqual(cuerpoSolicitudEquipo({ ...datos, motivo: '  Una demo  ' }), {
      tipo: 'equipo',
      equipoId: 2,
      fechaDesde: '2026-11-09',
      fechaHasta: '2026-11-12',
      motivo: 'Una demo',
    });
  });

  test('«hasta» empieza el día siguiente a la salida, y nunca antes de mañana', () => {
    assert.equal(minimoDeHasta('2026-11-09', HOY), '2026-11-10');
    assert.equal(minimoDeHasta('', HOY), '2026-11-07');
    assert.equal(minimoDeHasta('2026-11-01', HOY), '2026-11-07');
  });
});

describe('pedir más tiempo', () => {
  test('la fecha nueva debe ser posterior al vencimiento actual', () => {
    const datos = { fechaHasta: '2026-11-20', motivo: 'Se movió la presentación' };
    assert.equal(problemaDeMasTiempo(datos, '2026-11-13'), null);
    assert.equal(
      problemaDeMasTiempo({ ...datos, fechaHasta: '2026-11-13' }, '2026-11-13'),
      'La fecha nueva debe ser posterior al vencimiento actual (13 de noviembre)',
    );
    assert.equal(
      problemaDeMasTiempo({ ...datos, fechaHasta: '' }, '2026-11-13'),
      'Escribe la nueva fecha de devolución',
    );
    assert.equal(
      problemaDeMasTiempo({ ...datos, motivo: ' ' }, '2026-11-13'),
      'Escribe por qué necesitas más tiempo',
    );
  });

  test('el cuerpo lleva el préstamo y recorta el motivo', () => {
    assert.deepEqual(cuerpoMasTiempo(47, { fechaHasta: '2026-11-20', motivo: ' Una semana ' }), {
      tipo: 'mas_tiempo',
      prestamoId: 47,
      fechaHasta: '2026-11-20',
      motivo: 'Una semana',
    });
  });
});

describe('«Solicitud enviada»', () => {
  test('dice qué se pidió y que todavía no está reservado', () => {
    assert.equal(
      fraseDeEnviada(marcaDeEnviada(solicitud())),
      'Pediste Monitor 02 del 9 al 12 de noviembre. Todavía no está reservado: el encargado debe aprobarlo.',
    );
    assert.equal(
      fraseDeEnviada(marcaDeEnviada(solicitud({ fechaDesde: '2026-10-30' }))),
      'Pediste Monitor 02 del 30 de octubre al 12 de noviembre. Todavía no está reservado: el encargado debe aprobarlo.',
    );
    assert.equal(
      fraseDeEnviada(marcaDeEnviada(masTiempo())),
      'Pediste más tiempo para Laptop 12: devolverlo el 20 de noviembre. El encargado debe aprobarlo. Mientras tanto, tu fecha sigue siendo el 13 de noviembre.',
    );
  });

  test('solo se acepta una marca con la forma esperada (el estado de navegación es texto libre)', () => {
    assert.equal(esMarcaEnviada(marcaDeEnviada(solicitud())), true);
    assert.equal(esMarcaEnviada(marcaDeEnviada(masTiempo())), true);
    assert.equal(esMarcaEnviada(null), false);
    assert.equal(esMarcaEnviada('x'), false);
    assert.equal(
      esMarcaEnviada({ tipo: 'otro', equipo: 'a', desde: null, hasta: '2026-11-12', vence: null }),
      false,
    );
    assert.equal(
      esMarcaEnviada({ tipo: 'equipo', equipo: 'a', desde: null, hasta: 'mañana', vence: null }),
      false,
    );
    assert.equal(
      esMarcaEnviada({ tipo: 'equipo', equipo: 3, desde: null, hasta: '2026-11-12', vence: null }),
      false,
    );
  });
});

describe('responder una solicitud', () => {
  test('lee el código del error, venga o no en el cuerpo', () => {
    assert.equal(codigoDeError({ error: 'x', codigo: 'YA_RESPONDIDA' }), 'YA_RESPONDIDA');
    assert.equal(codigoDeError({ error: 'x' }), null);
    assert.equal(codigoDeError(undefined), null);
    assert.equal(codigoDeError('texto'), null);
  });

  test('distingue entre «otra persona ya respondió», «no se puede aprobar» y el resto', () => {
    assert.equal(falloAlResponder(409, { codigo: 'YA_RESPONDIDA' }), 'ya-respondida');
    assert.equal(falloAlResponder(409, { codigo: 'EQUIPO_NO_DISPONIBLE' }), 'no-aprobable');
    assert.equal(falloAlResponder(409, { codigo: 'FECHAS_VENCIDAS' }), 'no-aprobable');
    assert.equal(falloAlResponder(409, { codigo: 'PRESTAMO_DEVUELTO' }), 'no-aprobable');
    assert.equal(falloAlResponder(409, { codigo: 'CAMBIO' }), 'cambio');
    assert.equal(falloAlResponder(404, { error: 'La solicitud no existe' }), 'no-existe');
    assert.equal(falloAlResponder(400, { error: 'Escribe la razón del rechazo' }), 'otro');
    assert.equal(falloAlResponder(0, undefined), 'otro');
  });

  test('rechazar exige una razón, con el límite del servidor', () => {
    assert.equal(problemaDeRechazo(''), 'Escribe la razón del rechazo');
    assert.equal(problemaDeRechazo('   '), 'Escribe la razón del rechazo');
    assert.equal(problemaDeRechazo('Ya estaba prestado'), null);
    assert.equal(
      problemaDeRechazo('x'.repeat(501)),
      'La respuesta no puede pasar de 500 caracteres',
    );
  });
});
