import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  fechaHoraEn,
  franjaDeFalla,
  textoContador,
  textoRetraso,
  textoRevisionHecha,
  textoUltimaRevision,
  urlDeAviso,
} from '../src/avisos.ts';

// Cómo se cuenta cada aviso en pantalla: con valores sueltos, sin React.
describe('textoRetraso', () => {
  const vencido = (diasDeRetraso: number) => ({
    tipo: 'prestamo_vencido' as const,
    diasDeRetraso,
    fechaReferencia: '2026-11-26',
  });

  test('un préstamo vencido dice cuántos días lleva tarde', () => {
    assert.equal(textoRetraso(vencido(1)), '1 día tarde');
    assert.equal(textoRetraso(vencido(7)), '7 días tarde');
  });

  test('un mantenimiento dice «toca hoy» o desde cuándo venció', () => {
    const mantenimiento = (diasDeRetraso: number, fechaReferencia: string) => ({
      tipo: 'mantenimiento_pendiente' as const,
      diasDeRetraso,
      fechaReferencia,
    });
    assert.equal(textoRetraso(mantenimiento(0, '2026-12-03')), 'toca hoy');
    assert.equal(textoRetraso(mantenimiento(5, '2026-11-28')), 'venció el 28 nov');
  });
});

describe('textoContador', () => {
  test('sin avisos es solo «Avisos»; con avisos dice cuántos hay abiertos', () => {
    assert.equal(textoContador(0), 'Avisos');
    assert.equal(textoContador(1), 'Avisos, 1 abierto');
    assert.equal(textoContador(3), 'Avisos, 3 abiertos');
  });
});

describe('fechaHoraEn', () => {
  test('da el día y la hora en la zona pedida, no en la del navegador', () => {
    const iniciadoEn = '2026-12-03T12:00:00.000Z';
    assert.equal(fechaHoraEn(iniciadoEn, 'America/Guatemala'), '3 dic 2026, 06:00');
    assert.equal(fechaHoraEn(iniciadoEn, 'UTC'), '3 dic 2026, 12:00');
    // Cerca de la medianoche el día también cambia con la zona.
    assert.equal(fechaHoraEn('2026-12-04T05:59:00.000Z', 'America/Guatemala'), '3 dic 2026, 23:59');
  });
});

describe('textoUltimaRevision', () => {
  const zona = 'America/Guatemala';

  test('sin ninguna corrida dice que todavía no se ha revisado', () => {
    assert.equal(textoUltimaRevision(null, zona), 'Aún no se ha revisado');
  });

  test('con una corrida dice cuándo fue (en la zona de la revisión) y cómo salió', () => {
    const iniciadoEn = '2026-12-03T12:00:00.000Z';
    const texto = (estado: 'correcta' | 'fallida' | 'en_curso') =>
      textoUltimaRevision({ iniciadoEn, estado, avisosCreados: 2, error: null }, zona);
    assert.equal(texto('correcta'), 'Última revisión: 3 dic 2026, 06:00 · correcta');
    assert.match(texto('fallida'), /fallida$/);
    assert.match(texto('en_curso'), /en curso$/);
  });
});

describe('franjaDeFalla', () => {
  const corrida = (estado: 'correcta' | 'fallida' | 'en_curso', error: string | null) => ({
    iniciadoEn: '2026-12-03T12:00:00.000Z',
    estado,
    avisosCreados: 0,
    error,
  });

  test('el administrador ve el error y cómo reintentar', () => {
    const franja = franjaDeFalla('administrador', corrida('fallida', 'boom'));
    assert.equal(franja?.nivel, 'error');
    assert.match(franja?.texto ?? '', /boom/);
    assert.match(franja?.texto ?? '', /Revisar ahora/);
  });

  test('el encargado ve un texto simple, sin el detalle técnico', () => {
    const franja = franjaDeFalla('encargado', corrida('fallida', 'boom'));
    assert.equal(franja?.nivel, 'aviso');
    assert.equal(
      franja?.texto,
      'La última revisión falló, así que esta lista puede estar incompleta. Avisa al administrador.',
    );
    assert.ok(!franja?.texto.includes('boom'));
  });

  test('si el administrador no recibió detalle, igual se le avisa', () => {
    assert.match(franjaDeFalla('administrador', corrida('fallida', null))?.texto ?? '', /falló/);
  });

  test('no hay franja si la última revisión salió bien, sigue en curso o no existe', () => {
    assert.equal(franjaDeFalla('administrador', corrida('correcta', null)), null);
    assert.equal(franjaDeFalla('encargado', corrida('en_curso', null)), null);
    assert.equal(franjaDeFalla('administrador', null), null);
  });
});

describe('urlDeAviso', () => {
  test('un préstamo vencido lleva al préstamo, para cualquier rol', () => {
    const aviso = { tipo: 'prestamo_vencido' as const, prestamo: { id: 12, persona: 'Ana' } };
    assert.equal(urlDeAviso(aviso, 'encargado'), '/prestamos/12');
    assert.equal(urlDeAviso(aviso, 'administrador'), '/prestamos/12');
  });

  test('un mantenimiento lleva a donde se atiende: Equipos o Inventario según el rol', () => {
    const aviso = { tipo: 'mantenimiento_pendiente' as const, prestamo: null };
    assert.equal(urlDeAviso(aviso, 'administrador'), '/equipos');
    assert.equal(urlDeAviso(aviso, 'encargado'), '/inventario');
  });
});

describe('textoRevisionHecha', () => {
  test('dice cuántos avisos nuevos salieron, en singular o plural', () => {
    assert.equal(textoRevisionHecha(0), 'Revisión hecha: 0 avisos nuevos');
    assert.equal(textoRevisionHecha(1), 'Revisión hecha: 1 aviso nuevo');
    assert.equal(textoRevisionHecha(4), 'Revisión hecha: 4 avisos nuevos');
  });
});
