import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import { asertarEstado } from '../ayudas.ts';
import { crearEntorno, dia } from '../ayudasSolicitudes.ts';
import type { Cuenta, Entorno, Respuesta } from '../ayudasSolicitudes.ts';

const RONDAS = 6;

// Responder solicitudes a la vez: cada prueba lanza dos operaciones sobre lo mismo, repetidas varias
// rondas. Ninguna respuesta puede ser un 5xx, y lo que queda en la base tiene que ser coherente con
// lo que cada respuesta dijo (un solo préstamo, una sola fila de auditoría).
describe('solicitudes: operaciones a la vez sobre lo mismo, con la base real', () => {
  let e: Entorno;
  let encargado: Cuenta;
  let admin: Cuenta;
  let ana: Cuenta;
  let beto: Cuenta;

  before(async () => {
    e = await crearEntorno('concsolicitudes');
    encargado = await e.nuevaCuenta('encargado');
    admin = await e.nuevaCuenta('administrador');
    ana = await e.nuevaCuenta('usuario');
    beto = await e.nuevaCuenta('usuario');
  });
  after(() => e.cerrar());

  const sinError5xx = (...respuestas: Respuesta[]) => {
    for (const r of respuestas) {
      assert.ok(r.estado < 500, `respuesta ${r.estado}: ${JSON.stringify(r.cuerpo)}`);
    }
  };

  const idDe = (r: Respuesta) => (r.cuerpo as { solicitud: { id: number } }).solicitud.id;

  async function pedirEquipo(cuenta: Cuenta, equipoId: number): Promise<number> {
    const r = await e.pedir(cuenta, 'POST', '/api/solicitudes', {
      tipo: 'equipo',
      equipoId,
      fechaDesde: dia(0),
      fechaHasta: dia(6),
      motivo: 'Para la clase',
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    return idDe(r);
  }

  async function pedirMasTiempo(cuenta: Cuenta): Promise<{ id: number; prestamoId: number }> {
    const prestamo = await e.prestar(cuenta.personaId as number, { prevista: dia(3) });
    const r = await e.pedir(cuenta, 'POST', '/api/solicitudes', {
      tipo: 'mas_tiempo',
      prestamoId: prestamo.id,
      fechaHasta: dia(10),
      motivo: 'Más tiempo',
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    return { id: idDe(r), prestamoId: prestamo.id };
  }

  const estadoDe = async (id: number) => {
    const { rows } = await e.pool.query<{ estado: string }>(
      `select estado from solicitud where id = $1`,
      [id],
    );
    return rows[0].estado;
  };

  test('aprobar y rechazar a la vez: gana uno solo y la base queda con lo que ese dijo', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const id = await pedirEquipo(ana, equipoId);
      const [aprobar, rechazar] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'POST', `/api/solicitudes/${id}/rechazar`, { respuesta: 'No' }),
      ]);
      sinError5xx(aprobar, rechazar);
      assert.deepEqual(
        [aprobar.estado, rechazar.estado].sort(),
        [200, 409],
        JSON.stringify([aprobar, rechazar]),
      );
      if (aprobar.estado === 200) {
        assert.equal(await estadoDe(id), 'aprobada');
        assert.equal(await e.prestamosDelEquipo(equipoId), 1);
        asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.PRESTADO);
        assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 1);
        assert.equal(await e.contarAuditoria('rechazar_solicitud', id), 0);
      } else {
        assert.equal(await estadoDe(id), 'rechazada');
        assert.equal(await e.prestamosDelEquipo(equipoId), 0);
        asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.DISPONIBLE);
        assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 0);
        assert.equal(await e.contarAuditoria('rechazar_solicitud', id), 1);
      }
    }
  });

  test('aprobar la misma solicitud dos veces a la vez: un solo préstamo', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const id = await pedirEquipo(ana, equipoId);
      const [a, b] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
      ]);
      sinError5xx(a, b);
      assert.deepEqual([a.estado, b.estado].sort(), [200, 409]);
      assert.equal(await e.prestamosDelEquipo(equipoId), 1);
      assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 1);
    }
  });

  test('rechazar la misma solicitud dos veces a la vez: una sola fila de auditoría', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const id = await pedirEquipo(ana, await e.crearEquipo());
      const [a, b] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/rechazar`, { respuesta: 'Uno' }),
        e.pedir(admin, 'POST', `/api/solicitudes/${id}/rechazar`, { respuesta: 'Dos' }),
      ]);
      sinError5xx(a, b);
      assert.deepEqual([a.estado, b.estado].sort(), [200, 409]);
      assert.equal(await e.contarAuditoria('rechazar_solicitud', id), 1);
    }
  });

  test('dos solicitudes del mismo equipo aprobadas a la vez: solo una crea el préstamo', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const deAna = await pedirEquipo(ana, equipoId);
      const deBeto = await pedirEquipo(beto, equipoId);
      const [a, b] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${deAna}/aprobar`, {}),
        e.pedir(admin, 'POST', `/api/solicitudes/${deBeto}/aprobar`, {}),
      ]);
      sinError5xx(a, b);
      assert.deepEqual([a.estado, b.estado].sort(), [200, 409], JSON.stringify([a, b]));
      assert.equal(await e.prestamosDelEquipo(equipoId), 1);
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.PRESTADO);
      // La que perdió sigue en revisión, con el motivo, para que se rechace explicando.
      const perdedora = a.estado === 409 ? { id: deAna, r: a } : { id: deBeto, r: b };
      assert.equal(perdedora.r.cuerpo?.codigo, 'EQUIPO_NO_DISPONIBLE');
      assert.equal(await estadoDe(perdedora.id), 'en_revision');
      assert.equal(await e.contarAuditoria('aprobar_solicitud', perdedora.id), 0);
    }
  });

  test('aprobar contra un registro manual del mismo equipo a la vez: un solo préstamo', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const id = await pedirEquipo(ana, equipoId);
      const [aprobar, manual] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'POST', '/api/prestamos', {
          equipoId,
          persona: `Persona prueba concsolicitudes manual ${ronda}`,
          fechaSalida: dia(0),
          fechaPrevista: dia(4),
        }),
      ]);
      sinError5xx(aprobar, manual);
      // Gana uno solo: o se aprueba (y el registro manual recibe 409) o se registra a mano.
      const gano = aprobar.estado === 200 ? [200, 409] : [409, 201];
      assert.deepEqual([aprobar.estado, manual.estado], gano, JSON.stringify([aprobar, manual]));
      assert.equal(await e.prestamosDelEquipo(equipoId), 1);
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.PRESTADO);
      if (aprobar.estado === 200) {
        assert.equal(manual.estado, 409);
        assert.equal(await estadoDe(id), 'aprobada');
      } else {
        assert.equal(aprobar.estado, 409);
        assert.equal(manual.estado, 201);
        assert.equal(await estadoDe(id), 'en_revision');
        assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 0);
      }
    }
  });

  test('aprobar más tiempo contra una devolución a la vez: no se alarga un préstamo devuelto', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const { id, prestamoId } = await pedirMasTiempo(ana);
      const [aprobar, devolucion] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'POST', `/api/prestamos/${prestamoId}/devolucion`, {
          fechaDevolucion: dia(0),
        }),
      ]);
      sinError5xx(aprobar, devolucion);
      // La devolución siempre se hace; aprobar o llegó antes (alarga y luego se devuelve) o después.
      assert.equal(devolucion.estado, 200, JSON.stringify(devolucion));
      const { rows } = await e.pool.query(
        `select fecha_prevista::text as prevista, fecha_devolucion is not null as devuelto
           from prestamo where id = $1`,
        [prestamoId],
      );
      assert.equal(rows[0].devuelto, true);
      if (aprobar.estado === 200) {
        assert.equal(rows[0].prevista, dia(10));
        assert.equal(await e.contarAuditoria('corregir_fecha', prestamoId), 1);
      } else {
        assert.equal(aprobar.estado, 409);
        assert.equal(aprobar.cuerpo?.codigo, 'PRESTAMO_DEVUELTO');
        assert.equal(rows[0].prevista, dia(3));
        assert.equal(await e.contarAuditoria('corregir_fecha', prestamoId), 0);
        assert.equal(await estadoDe(id), 'en_revision');
      }
    }
  });

  test('aprobar más tiempo contra una corrección de fecha a la vez: la auditoría encadena', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const { id, prestamoId } = await pedirMasTiempo(ana);
      const [aprobar, correccion] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'PATCH', `/api/prestamos/${prestamoId}`, { fechaPrevista: dia(5) }),
      ]);
      sinError5xx(aprobar, correccion);
      assert.equal(correccion.estado, 200, JSON.stringify(correccion));
      assert.ok([200, 409].includes(aprobar.estado), JSON.stringify(aprobar));
      // Cada cambio de fecha deja su fila, y la cadena de «antes» y «después» no tiene huecos:
      // la fecha final es la del último cambio.
      const { rows } = await e.pool.query(
        `select datos->'fecha_prevista'->>'antes' as antes, datos->'fecha_prevista'->>'despues' as despues
           from auditoria where accion = 'corregir_fecha' and registro_id = $1 order by id`,
        [prestamoId],
      );
      const prestamo = await e.pool.query(
        `select fecha_prevista::text as prevista from prestamo where id = $1`,
        [prestamoId],
      );
      assert.equal(rows.length, aprobar.estado === 200 ? 2 : 1);
      assert.equal(rows[0].antes, dia(3));
      if (rows.length === 2) assert.equal(rows[1].antes, rows[0].despues);
      assert.equal(rows.at(-1).despues, prestamo.rows[0].prevista);
    }
  });

  test('dos peticiones iguales a la vez: una se crea y la otra es 409, sin 5xx', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const cuerpo = {
        tipo: 'equipo',
        equipoId,
        fechaDesde: dia(0),
        fechaHasta: dia(4),
        motivo: 'Doble clic',
      };
      const [a, b] = await Promise.all([
        e.pedir(ana, 'POST', '/api/solicitudes', cuerpo),
        e.pedir(ana, 'POST', '/api/solicitudes', cuerpo),
      ]);
      sinError5xx(a, b);
      assert.deepEqual([a.estado, b.estado].sort(), [201, 409], JSON.stringify([a, b]));
    }
  });

  test('pedir más tiempo contra una devolución a la vez: no queda pendiente sobre un préstamo devuelto sin avisar', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const prestamo = await e.prestar(beto.personaId as number, { prevista: dia(3) });
      const [pedida, devolucion] = await Promise.all([
        e.pedir(beto, 'POST', '/api/solicitudes', {
          tipo: 'mas_tiempo',
          prestamoId: prestamo.id,
          fechaHasta: dia(9),
          motivo: 'Más tiempo',
        }),
        e.pedir(encargado, 'POST', `/api/prestamos/${prestamo.id}/devolucion`, {
          fechaDevolucion: dia(0),
        }),
      ]);
      sinError5xx(pedida, devolucion);
      assert.equal(devolucion.estado, 200);
      assert.ok([201, 409].includes(pedida.estado), JSON.stringify(pedida));
      const { rows } = await e.pool.query(
        `select count(*)::int as n from solicitud where prestamo_id = $1`,
        [prestamo.id],
      );
      assert.equal(rows[0].n, pedida.estado === 201 ? 1 : 0);
    }
  });

  test('aprobar más tiempo contra eliminar el préstamo a la vez: nunca un 5xx por deadlock', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const { id, prestamoId } = await pedirMasTiempo(ana);
      const [aprobar, eliminar] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'DELETE', `/api/prestamos/${prestamoId}`, { motivo: 'Por error' }),
      ]);
      sinError5xx(aprobar, eliminar);
      assert.equal(eliminar.estado, 200, JSON.stringify(eliminar));
      assert.ok([200, 404].includes(aprobar.estado), JSON.stringify(aprobar));
    }
  });

  test('aprobar un equipo contra eliminar ese equipo a la vez: nunca un 5xx por deadlock', async () => {
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const equipoId = await e.crearEquipo();
      const id = await pedirEquipo(ana, equipoId);
      const [aprobar, eliminar] = await Promise.all([
        e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {}),
        e.pedir(admin, 'DELETE', `/api/equipos/${equipoId}`),
      ]);
      sinError5xx(aprobar, eliminar);
      // O se elimina primero (la solicitud se borra en cascada y aprobar da 404), o se aprueba
      // primero (nace el préstamo y el equipo ya tiene historial: eliminar da 409).
      assert.ok([204, 409].includes(eliminar.estado), JSON.stringify(eliminar));
      assert.ok([200, 404, 409].includes(aprobar.estado), JSON.stringify(aprobar));
      assert.notEqual(aprobar.estado === 200, eliminar.estado === 204);
    }
  });
});
