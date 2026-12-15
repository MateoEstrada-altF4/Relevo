import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fechaLarga } from '../src/formato.ts';
import {
  buscarMiPrestamo,
  busquedaDeMisPrestamos,
  conteosDeFiltros,
  contarVencidos,
  duracionEnDias,
  enMisManos,
  filtrarDisponibles,
  filtrarMisPrestamos,
  filtroDesdeUrl,
  frasePrestamo,
  pieDeMiEquipo,
  textoDisponibles,
  textoMiAviso,
  textoVencidos,
  unirPaginas,
} from '../src/misPrestamos.ts';
import type { MiPrestamo, PaginaMisPrestamos } from '../src/misPrestamos.ts';

// Las pantallas de consulta del usuario, con valores sueltos y sin React. «Hoy» siempre se pasa:
// nada depende del reloj.
const HOY = '2026-11-06';

function prestamo(cambios: Partial<MiPrestamo> & { id: number }): MiPrestamo {
  return {
    equipo: { id: cambios.id, tipo: 'laptop', numero: cambios.id },
    estado: 'activo',
    fechaSalida: '2026-11-02',
    fechaPrevista: '2026-11-13',
    fechaDevolucion: null,
    diasDeRetraso: 0,
    nota: null,
    observacionesDevolucion: null,
    conSolicitudPendiente: false,
    ...cambios,
  };
}

const activo = prestamo({ id: 12 });
const vencido = prestamo({ id: 4, fechaPrevista: '2026-10-30' });
const devuelto = prestamo({ id: 2, fechaDevolucion: '2026-10-14', fechaPrevista: '2026-10-15' });

describe('fechaLarga', () => {
  test('dice el día de la semana sin que lo corra la zona horaria', () => {
    assert.equal(fechaLarga('2026-11-13'), 'viernes 13 de noviembre');
    assert.equal(fechaLarga('2026-01-01'), 'jueves 1 de enero');
  });

  test('sin el día de la semana', () => {
    assert.equal(fechaLarga('2026-10-30', false), '30 de octubre');
  });
});

describe('lo que tiene en las manos', () => {
  test('solo los abiertos, del que vence antes al que vence después', () => {
    assert.deepEqual(
      enMisManos([activo, devuelto, vencido]).map((p) => p.id),
      [4, 12],
    );
  });

  test('cuenta los vencidos con el «hoy» de quien mira, no con el del servidor', () => {
    assert.equal(contarVencidos([activo, devuelto, vencido], HOY), 1);
    // El mismo día de la fecha prevista aún no está vencido.
    assert.equal(contarVencidos([vencido], '2026-10-30'), 0);
    assert.equal(contarVencidos([vencido], '2026-10-31'), 1);
  });

  test('el aviso de la franja concuerda en número', () => {
    assert.equal(textoVencidos(1), 'Tienes un equipo vencido.');
    assert.equal(textoVencidos(3), 'Tienes 3 equipos vencidos.');
  });

  test('el pie de la etiqueta y la frase cambian si está vencido', () => {
    assert.equal(pieDeMiEquipo(activo, HOY), 'vuelve 13 nov');
    assert.equal(pieDeMiEquipo(vencido, HOY), 'venció 30 oct');
    assert.equal(
      frasePrestamo(activo, HOY),
      'Devuélvelo al encargado a más tardar el viernes 13 de noviembre.',
    );
    assert.match(frasePrestamo(vencido, HOY), /^Debías devolverlo el 30 de octubre\./);
    assert.equal(frasePrestamo(devuelto, HOY), 'Lo devolviste el 14 de octubre.');
  });

  test('la duración va de la salida a la fecha prevista', () => {
    assert.equal(duracionEnDias(activo), 11);
  });
});

describe('Mis préstamos', () => {
  const todos = [activo, vencido, devuelto];

  test('«Activos» incluye al vencido, porque sigue en sus manos', () => {
    assert.deepEqual(
      filtrarMisPrestamos(todos, 'activos').map((p) => p.id),
      [12, 4],
    );
    assert.deepEqual(
      filtrarMisPrestamos(todos, 'devueltos').map((p) => p.id),
      [2],
    );
    assert.equal(filtrarMisPrestamos(todos, 'todos').length, 3);
  });

  test('los números de las pastillas salen del historial completo', () => {
    assert.deepEqual(conteosDeFiltros({ activos: 1, vencidos: 1, devueltos: 2 }), {
      todos: 4,
      activos: 2,
      devueltos: 2,
    });
  });

  test('un filtro mal escrito en la dirección vuelve a «todos»', () => {
    assert.equal(filtroDesdeUrl('activos'), 'activos');
    assert.equal(filtroDesdeUrl('vencidos'), 'todos');
    assert.equal(filtroDesdeUrl(null), 'todos');
  });

  test('«Volver» recuerda el filtro, pero solo uno válido', () => {
    assert.equal(busquedaDeMisPrestamos({ lista: 'estado=devueltos' }), '?estado=devueltos');
    assert.equal(busquedaDeMisPrestamos({ lista: 'estado=todos' }), '');
    assert.equal(busquedaDeMisPrestamos({ lista: 'estado=x&otro=1' }), '');
    assert.equal(busquedaDeMisPrestamos({ lista: 3 }), '');
    assert.equal(busquedaDeMisPrestamos(null), '');
  });

  test('junta las páginas en orden y conserva los conteos de la primera', () => {
    const pagina = (n: number, ids: number[]): PaginaMisPrestamos => ({
      prestamos: ids.map((id) => prestamo({ id })),
      total: 3,
      pagina: n,
      paginas: 2,
      conteos: { activos: 3, vencidos: 0, devueltos: 0 },
    });
    const unida = unirPaginas([pagina(1, [1, 2]), pagina(2, [3])]);
    assert.deepEqual(
      unida.prestamos.map((p) => p.id),
      [1, 2, 3],
    );
    assert.equal(unida.paginas, 1);
    // Un préstamo que cambió de página entre las dos peticiones no sale dos veces.
    const repetida = unirPaginas([pagina(1, [1, 2]), pagina(2, [2, 3])]);
    assert.deepEqual(
      repetida.prestamos.map((p) => p.id),
      [1, 2, 3],
    );
    assert.deepEqual(unida.conteos, { activos: 3, vencidos: 0, devueltos: 0 });
  });

  test('busca el préstamo por el id de la dirección y rechaza lo que no es un id', () => {
    assert.equal(buscarMiPrestamo([activo, vencido], '4')?.id, 4);
    assert.equal(buscarMiPrestamo([activo], '99'), null);
    assert.equal(buscarMiPrestamo([activo], '12abc'), null);
    assert.equal(buscarMiPrestamo([activo], '0'), null);
    assert.equal(buscarMiPrestamo([activo], ''), null);
  });
});

describe('Equipos disponibles', () => {
  const equipos = [
    { id: 1, tipo: 'laptop', numero: 9 },
    { id: 2, tipo: 'monitor', numero: 2 },
    { id: 3, tipo: 'cámara', numero: 1 },
  ];

  test('busca por el nombre que se ve, sin importar mayúsculas ni tildes', () => {
    assert.deepEqual(
      filtrarDisponibles(equipos, 'laptop 09').map((e) => e.id),
      [1],
    );
    assert.deepEqual(
      filtrarDisponibles(equipos, 'CAMARA').map((e) => e.id),
      [3],
    );
    assert.deepEqual(
      filtrarDisponibles(equipos, 'mon').map((e) => e.id),
      [2],
    );
  });

  test('sin búsqueda devuelve todos', () => {
    assert.equal(filtrarDisponibles(equipos, '  ').length, 3);
  });

  test('el resumen concuerda en número', () => {
    assert.equal(textoDisponibles(0), 'Ahora mismo no hay equipos disponibles.');
    assert.equal(textoDisponibles(1), 'Hay 1 equipo que puedes solicitar.');
    assert.equal(textoDisponibles(4), 'Hay 4 equipos que puedes solicitar.');
  });
});

describe('Mis avisos', () => {
  test('dice qué equipo, desde cuándo y cuántos días lleva tarde', () => {
    const aviso = {
      id: 1,
      fechaReferencia: '2026-10-30',
      diasDeRetraso: 7,
      equipo: { id: 4, tipo: 'monitor', numero: 4 },
      prestamoId: 9,
    };
    assert.deepEqual(textoMiAviso(aviso), {
      titulo: 'Devuelve Monitor 04: venció el 30 de octubre',
      detalle: '7 días tarde. Llévalo al encargado lo antes posible.',
    });
    assert.match(textoMiAviso({ ...aviso, diasDeRetraso: 1 }).detalle, /^1 día tarde/);
  });
});
