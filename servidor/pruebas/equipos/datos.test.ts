import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ConsultaBd } from '../../src/bd.ts';
import { crearEquipo } from '../../src/equipos/datos.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import { TIPO_DE_PRUEBA } from '../ayudas.ts';

// El reintento del número automático, con una base falsa: así el choque entre dos altas
// simultáneas ocurre siempre, no solo cuando las dos peticiones coinciden por casualidad.

const FILA_EQUIPO = {
  id: 7,
  tipo: TIPO_DE_PRUEBA,
  numero: 13,
  numero_serie: null,
  estado: EstadoEquipo.DISPONIBLE,
  ultimo_mantenimiento: null,
  proximo_mantenimiento: null,
  frecuencia_mantenimiento_meses: null,
  dado_de_baja_en: null,
  prestamos: 0,
  tiene_historial: false,
};

const CHOQUE_DE_NUMERO = Object.assign(new Error('duplicate key'), {
  code: '23505',
  constraint: 'equipo_tipo_equipo_id_numero_key',
});

// Base falsa: el primer INSERT choca con el índice único del número; los siguientes funcionan.
function baseQueChocaUnaVez() {
  let inserts = 0;
  const bd = {
    async query(texto: string) {
      if (texto.includes('insert into equipo')) {
        inserts += 1;
        if (inserts === 1) throw CHOQUE_DE_NUMERO;
        return { rows: [{ id: 7 }], rowCount: 1 };
      }
      return { rows: [FILA_EQUIPO], rowCount: 1 };
    },
  } as unknown as ConsultaBd;
  return { bd, inserts: () => inserts };
}

describe('crearEquipo: número automático', () => {
  test('si el número calculado choca, se reintenta una vez y se crea', async () => {
    const { bd, inserts } = baseQueChocaUnaVez();
    const resultado = await crearEquipo(bd, { tipo: TIPO_DE_PRUEBA });
    assert.ok('equipo' in resultado);
    assert.equal(inserts(), 2);
  });

  test('si el número lo escribió la persona, no se reintenta: el choque es real', async () => {
    const { bd, inserts } = baseQueChocaUnaVez();
    const resultado = await crearEquipo(bd, { tipo: TIPO_DE_PRUEBA, numero: 13 });
    assert.deepEqual(resultado, { problema: 'numero' });
    assert.equal(inserts(), 1);
  });
});
