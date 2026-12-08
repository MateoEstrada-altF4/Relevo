import assert from 'node:assert/strict';
import { after, describe, mock, test } from 'node:test';
import { crearPool } from '../../src/bd.ts';
import type { ConsultaBd } from '../../src/bd.ts';
import {
  cerrarCorridasAtascadas,
  debeRevisar,
  iniciarReloj,
  tocaRevisar,
} from '../../src/revision/reloj.ts';

// Guatemala está en UTC−6 y no tiene horario de verano: las 06:00 locales son las 12:00 UTC.
const ZONA = 'America/Guatemala';
const hora = (iso: string) => new Date(iso);

describe('debeRevisar', () => {
  const base = { horaRevision: '06:00', zona: ZONA };

  test('antes de la hora no revisa; a la hora sí', () => {
    const sinCorridas = { ...base, ultimaCorrida: null };
    assert.equal(debeRevisar({ ...sinCorridas, ahora: hora('2026-12-03T11:59:00Z') }), false);
    assert.equal(debeRevisar({ ...sinCorridas, ahora: hora('2026-12-03T12:00:00Z') }), true);
  });

  test('si el servidor estuvo apagado a la hora, revisa al volver (recuperación)', () => {
    const entrada = { ...base, ultimaCorrida: null, ahora: hora('2026-12-03T15:00:00Z') };
    assert.equal(debeRevisar(entrada), true);
  });

  test('con una corrida de hoy no vuelve a revisar, y una de ayer no cuenta', () => {
    const ahora = hora('2026-12-03T15:00:00Z');
    assert.equal(
      debeRevisar({ ...base, ahora, ultimaCorrida: hora('2026-12-03T12:00:10Z') }),
      false,
    );
    assert.equal(
      debeRevisar({ ...base, ahora, ultimaCorrida: hora('2026-12-02T12:00:00Z') }),
      true,
    );
  });

  test('el cambio de día es el de Guatemala, no el de UTC', () => {
    // 05:30Z del día 3 todavía es el día 2 en Guatemala (23:30): hoy no hubo corrida.
    const ayerTarde = { ...base, ahora: hora('2026-12-03T12:00:00Z') };
    assert.equal(debeRevisar({ ...ayerTarde, ultimaCorrida: hora('2026-12-03T05:30:00Z') }), true);
    // 05:59Z del día 4 todavía es el día 3 en Guatemala (23:59): la corrida de hoy ya cuenta.
    const casiMedianoche = { ...base, ahora: hora('2026-12-04T05:59:00Z') };
    assert.equal(
      debeRevisar({ ...casiMedianoche, ultimaCorrida: hora('2026-12-03T12:00:00Z') }),
      false,
    );
  });

  test('acepta la hora con segundos, como la devuelve la base', () => {
    const entrada = { ...base, horaRevision: '06:00:00', ultimaCorrida: null };
    assert.equal(debeRevisar({ ...entrada, ahora: hora('2026-12-03T12:00:00Z') }), true);
    assert.equal(debeRevisar({ ...entrada, ahora: hora('2026-12-03T11:59:59Z') }), false);
  });
});

describe('debeRevisar (corrida manual temprana)', () => {
  const base = { horaRevision: '06:00', zona: ZONA };

  test('una corrida manual anterior a la hora no cuenta como la del día', () => {
    const ahora = hora('2026-12-03T12:00:00Z');
    // 05:30 y 05:59:59 locales: todavía falta la programada de las 06:00.
    assert.equal(
      debeRevisar({ ...base, ahora, ultimaCorrida: hora('2026-12-03T11:30:00Z') }),
      true,
    );
    assert.equal(
      debeRevisar({ ...base, ahora, ultimaCorrida: hora('2026-12-03T11:59:59Z') }),
      true,
    );
    // 06:00:10 local: ya es la corrida del día.
    assert.equal(
      debeRevisar({ ...base, ahora, ultimaCorrida: hora('2026-12-03T12:00:10Z') }),
      false,
    );
  });
});

describe('iniciarReloj', () => {
  test('un fallo de la base se anota en el registro y no tumba el servidor', async () => {
    const avisos = mock.method(console, 'error', () => {});
    const baseCaida = {
      query: () => Promise.reject(new Error('sin base')),
    } as unknown as ConsultaBd;

    const detener = iniciarReloj(baseCaida, { cadaMs: 5 });
    await new Promise((resolver) => setTimeout(resolver, 60));
    detener();
    const llamadas = avisos.mock.callCount();
    // Detenido, ya no sigue vuelta tras vuelta (el espía sigue activo para comprobarlo).
    await new Promise((resolver) => setTimeout(resolver, 30));
    const despues = avisos.mock.callCount();
    avisos.mock.restore();

    assert.ok(llamadas >= 1, 'debía anotar el error');
    assert.equal(despues, llamadas);
  });
});

// La lectura de la configuración y de la última corrida, con la base real. Se usa un día lejano
// (2099) en el que nunca hubo corridas, así el resultado no depende de lo que haya en la base.
describe('tocaRevisar', () => {
  const pool = crearPool();
  after(() => pool.end());

  test('lee la hora y la zona de la configuración: antes de las 06:00 de Guatemala no, después sí', async () => {
    assert.equal(await tocaRevisar(pool, hora('2099-01-01T11:59:00Z')), false);
    assert.equal(await tocaRevisar(pool, hora('2099-01-01T12:00:00Z')), true);
  });

  // Un solo reloj: la hora sale de la base en la MISMA consulta que lee la configuración y la
  // última corrida, no del reloj de Node (que puede ir distinto al de PostgreSQL).
  function baseFalsa(ahoraDeLaBase: string) {
    const llamadas: string[] = [];
    const bd = {
      query: (texto: string) => {
        llamadas.push(texto);
        return Promise.resolve({
          rows: [
            {
              hora_revision: '06:00:00',
              zona_horaria: ZONA,
              ultima: null,
              ahora: hora(ahoraDeLaBase),
            },
          ],
        });
      },
    } as unknown as ConsultaBd;
    return { bd, llamadas };
  }

  test('sin hora propia hace una sola consulta y usa la hora de la base', async () => {
    const despues = baseFalsa('2026-12-03T12:00:00Z');
    assert.equal(await tocaRevisar(despues.bd), true);
    assert.equal(despues.llamadas.length, 1);

    const antes = baseFalsa('2026-12-03T11:59:00Z');
    assert.equal(await tocaRevisar(antes.bd), false);
  });

  test('si se le da una hora, usa esa y no la de la base', async () => {
    const { bd } = baseFalsa('2026-12-03T11:59:00Z');
    assert.equal(await tocaRevisar(bd, hora('2026-12-03T12:00:00Z')), true);
  });
});

// Cerrar como fallidas las corridas que quedaron «en curso» (se cayó la conexión o se cerró el
// servidor a mitad). Con la base real; cada prueba inserta sus corridas y las borra al terminar.
describe('cerrarCorridasAtascadas', () => {
  const pool = crearPool();
  const ids: number[] = [];
  after(async () => {
    await pool.query('delete from ejecucion_revision where id = any($1::int[])', [ids]);
    await pool.end();
  });

  async function corridaEnCurso(hace: string): Promise<number> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into ejecucion_revision (estado, iniciado_en)
       values ('en_curso', now() - $1::interval) returning id`,
      [hace],
    );
    ids.push(rows[0].id);
    return rows[0].id;
  }

  async function corrida(id: number) {
    const { rows } = await pool.query<{
      estado: string;
      error: string | null;
      finalizado_en: Date | null;
    }>('select estado, error, finalizado_en from ejecucion_revision where id = $1', [id]);
    return rows[0];
  }

  test('una corrida en curso de hace una hora pasa a fallida, con su mensaje', async () => {
    const id = await corridaEnCurso('1 hour');

    const cerradas = await cerrarCorridasAtascadas(pool);

    assert.ok(cerradas >= 1);
    const fila = await corrida(id);
    assert.equal(fila.estado, 'fallida');
    assert.equal(fila.error, 'La revisión no terminó (se interrumpió)');
    assert.ok(fila.finalizado_en);
  });

  test('una corrida en curso de hace 5 minutos no se toca', async () => {
    const id = await corridaEnCurso('5 minutes');

    await cerrarCorridasAtascadas(pool);

    const fila = await corrida(id);
    assert.equal(fila.estado, 'en_curso');
    assert.equal(fila.error, null);
    assert.equal(fila.finalizado_en, null);
  });
});
