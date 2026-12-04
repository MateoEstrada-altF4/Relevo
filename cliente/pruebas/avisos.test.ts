import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fechaHora } from '../src/auditoria.ts';
import {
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

describe('textoUltimaRevision', () => {
  test('sin ninguna corrida dice que todavía no se ha revisado', () => {
    assert.equal(textoUltimaRevision(null), 'Aún no se ha revisado');
  });

  test('con una corrida dice cuándo fue y cómo salió', () => {
    const iniciadoEn = '2026-12-03T12:00:00.000Z';
    const texto = (estado: 'correcta' | 'fallida' | 'en_curso') =>
      textoUltimaRevision({ iniciadoEn, estado, avisosCreados: 2 });
    assert.equal(texto('correcta'), `Última revisión: ${fechaHora(iniciadoEn)} · correcta`);
    assert.match(texto('fallida'), /fallida$/);
    assert.match(texto('en_curso'), /en curso$/);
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
