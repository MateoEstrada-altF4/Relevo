import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { PaginaSolicitudes, Solicitud } from '../../src/solicitudes/datos.ts';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import { asertarEstado, fijarEstado } from '../ayudas.ts';
import { crearEntorno, dia } from '../ayudasSolicitudes.ts';
import type { Cuenta, Entorno } from '../ayudasSolicitudes.ts';

// Las rutas de solicitudes con la base real: cada una con sus 400, 401, 403, 404 y 409, y que un
// usuario no vea ni toque lo de otro.
describe('solicitudes: rutas con la base real', () => {
  let e: Entorno;
  let ana: Cuenta;
  let beto: Cuenta;
  let sinPersona: Cuenta;
  let encargado: Cuenta;
  let admin: Cuenta;

  before(async () => {
    e = await crearEntorno('solicitudes');
    ana = await e.nuevaCuenta('usuario');
    beto = await e.nuevaCuenta('usuario');
    sinPersona = await e.nuevaCuenta('usuario', false);
    encargado = await e.nuevaCuenta('encargado');
    admin = await e.nuevaCuenta('administrador');
  });
  after(() => e.cerrar());

  const pedirEquipo = (cuenta: Cuenta, equipoId: number, extra: object = {}) =>
    e.pedir(cuenta, 'POST', '/api/solicitudes', {
      tipo: 'equipo',
      equipoId,
      fechaDesde: dia(0),
      fechaHasta: dia(5),
      motivo: 'Para la clase',
      ...extra,
    });

  const idDe = (r: { cuerpo: Record<string, unknown> | null }) =>
    (r.cuerpo as { solicitud: { id: number } }).solicitud.id;

  describe('POST /api/solicitudes', () => {
    test('un usuario pide un equipo disponible: queda en revisión y a nombre de su persona', async () => {
      const equipoId = await e.crearEquipo();
      const r = await pedirEquipo(ana, equipoId);
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      const solicitud = (r.cuerpo as { solicitud: Solicitud }).solicitud;
      assert.equal(solicitud.tipo, 'equipo');
      assert.equal(solicitud.estado, 'en_revision');
      assert.equal(solicitud.persona.id, ana.personaId);
      assert.equal(solicitud.equipo.id, equipoId);
      assert.equal(solicitud.fechaDesde, dia(0));
      assert.equal(solicitud.fechaHasta, dia(5));
      assert.equal(solicitud.motivo, 'Para la clase');
      assert.equal(solicitud.respuesta, null);
      // Pedir no aparta nada: el equipo sigue disponible.
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.DISPONIBLE);
    });

    test('la persona sale de la cuenta, nunca del cuerpo', async () => {
      const equipoId = await e.crearEquipo();
      const r = await pedirEquipo(ana, equipoId, { personaId: beto.personaId, persona: 'Otra' });
      assert.equal(r.estado, 201);
      const solicitud = (r.cuerpo as { solicitud: { persona: { id: number } } }).solicitud;
      assert.equal(solicitud.persona.id, ana.personaId);
    });

    test('una cuenta sin persona recibe un error claro (409 SIN_PERSONA)', async () => {
      const r = await pedirEquipo(sinPersona, await e.crearEquipo());
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.codigo, 'SIN_PERSONA');
      assert.match(String(r.cuerpo?.error), /persona/);
    });

    test('un equipo que no está disponible no se puede pedir (409), ni uno que no existe (400)', async () => {
      for (const estado of [
        EstadoEquipo.PRESTADO,
        EstadoEquipo.EN_MANTENIMIENTO,
        EstadoEquipo.DE_BAJA,
      ]) {
        const r = await pedirEquipo(ana, await e.crearEquipo(estado));
        assert.equal(r.estado, 409, estado);
        assert.equal(r.cuerpo?.codigo, 'EQUIPO_NO_DISPONIBLE');
      }
      const inexistente = await pedirEquipo(ana, 2_000_000_000);
      assert.equal(inexistente.estado, 400);
      assert.equal(inexistente.cuerpo?.codigo, 'EQUIPO_NO_EXISTE');
    });

    test('la misma persona no puede tener dos solicitudes en revisión del mismo equipo (409)', async () => {
      const equipoId = await e.crearEquipo();
      assert.equal((await pedirEquipo(ana, equipoId)).estado, 201);
      const repetida = await pedirEquipo(ana, equipoId);
      assert.equal(repetida.estado, 409);
      assert.equal(repetida.cuerpo?.codigo, 'SOLICITUD_DUPLICADA');
      // Otra persona sí puede pedir el mismo equipo: pedir no aparta nada.
      assert.equal((await pedirEquipo(beto, equipoId)).estado, 201);
    });

    test('datos inválidos: 400 con el mensaje en español', async () => {
      const equipoId = await e.crearEquipo();
      const casos: Array<[object, RegExp]> = [
        [{ tipo: 'otro' }, /tipo debe ser/],
        [{ tipo: undefined }, /tipo debe ser/],
        [{ equipoId: 'x' }, /Elige un equipo/],
        [{ motivo: '   ' }, /para qué/],
        [{ motivo: 'a'.repeat(501) }, /no puede pasar de 500/],
        [{ fechaDesde: '2026-02-30' }, /AAAA-MM-DD/],
        [{ fechaDesde: dia(-5) }, /anterior a hoy/],
        [{ fechaHasta: dia(0) }, /posterior a la inicial/],
        [{ fechaHasta: dia(-1) }, /posterior a la inicial/],
      ];
      for (const [cambio, mensaje] of casos) {
        const r = await pedirEquipo(ana, equipoId, cambio);
        assert.equal(r.estado, 400, JSON.stringify(cambio));
        assert.match(String(r.cuerpo?.error), mensaje, JSON.stringify(cambio));
      }
      assert.equal(
        (await e.pedir(ana, 'POST', '/api/solicitudes', 'no soy un objeto')).estado,
        400,
      );
    });

    test('más tiempo: sobre un préstamo propio y abierto, con fecha posterior al vencimiento', async () => {
      const prestamo = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      const r = await e.pedir(ana, 'POST', '/api/solicitudes', {
        tipo: 'mas_tiempo',
        prestamoId: prestamo.id,
        fechaHasta: dia(10),
        motivo: 'Falta terminar el proyecto',
      });
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      const solicitud = (r.cuerpo as { solicitud: Solicitud }).solicitud;
      assert.equal(solicitud.tipo, 'mas_tiempo');
      assert.equal(solicitud.equipo.id, prestamo.equipoId);
      assert.deepEqual(solicitud.prestamo, { id: prestamo.id, fechaPrevista: dia(3) });
      assert.equal(solicitud.fechaDesde, null);
      assert.equal(solicitud.fechaHasta, dia(10));
    });

    test('más tiempo: ajeno o inexistente 404, devuelto 409, fecha no posterior 400, repetido 409', async () => {
      const mio = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      const deBeto = await e.prestar(beto.personaId as number, { prevista: dia(3) });
      const pedir = (cuenta: Cuenta, prestamoId: number, fechaHasta = dia(10)) =>
        e.pedir(cuenta, 'POST', '/api/solicitudes', {
          tipo: 'mas_tiempo',
          prestamoId,
          fechaHasta,
          motivo: 'Más tiempo',
        });

      // El préstamo de otra persona se responde igual que uno que no existe.
      const ajeno = await pedir(ana, deBeto.id);
      const inexistente = await pedir(ana, 2_000_000_000);
      assert.equal(ajeno.estado, 404);
      assert.deepEqual(ajeno.cuerpo, inexistente.cuerpo);
      assert.equal(inexistente.estado, 404);

      // La fecha nueva debe pasar del vencimiento de ahora (dia(3)): la misma o una anterior no.
      for (const fecha of [dia(3), dia(2)]) {
        const r = await pedir(ana, mio.id, fecha);
        assert.equal(r.estado, 400, fecha);
        assert.match(String(r.cuerpo?.error), /posterior al vencimiento actual/);
      }
      assert.equal((await pedir(ana, mio.id, dia(10))).estado, 201);
      const repetida = await pedir(ana, mio.id, dia(12));
      assert.equal(repetida.estado, 409);
      assert.equal(repetida.cuerpo?.codigo, 'SOLICITUD_DUPLICADA');

      // Un préstamo ya devuelto no se alarga.
      const cerrado = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      await e.pool.query(
        `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = registrado_por
          where id = $1`,
        [cerrado.id, dia(0)],
      );
      const devuelto = await pedir(ana, cerrado.id);
      assert.equal(devuelto.estado, 409);
      assert.equal(devuelto.cuerpo?.codigo, 'PRESTAMO_DEVUELTO');
    });

    test('solo el rol usuario pide: sin sesión 401, encargado y administrador 403', async () => {
      const cuerpo = {
        tipo: 'equipo',
        equipoId: 1,
        fechaDesde: dia(0),
        fechaHasta: dia(1),
        motivo: 'x',
      };
      assert.equal((await e.pedir(null, 'POST', '/api/solicitudes', cuerpo)).estado, 401);
      assert.equal((await e.pedir(encargado, 'POST', '/api/solicitudes', cuerpo)).estado, 403);
      assert.equal((await e.pedir(admin, 'POST', '/api/solicitudes', cuerpo)).estado, 403);
    });
  });

  describe('GET /api/solicitudes', () => {
    test('cada usuario ve solo las suyas; encargado y administrador ven todas', async () => {
      const deAna = idDe(await pedirEquipo(ana, await e.crearEquipo()));
      const deBeto = idDe(await pedirEquipo(beto, await e.crearEquipo()));

      // Recorre todas las páginas: los demás archivos de pruebas corren a la vez sobre la misma
      // base y dejan solicitudes en revisión, así que las dos de este test pueden no caer en la
      // primera página (la lista trae primero las más antiguas, 20 por página).
      const ids = async (cuenta: Cuenta, consulta = '') => {
        const todos: number[] = [];
        let pagina = 1;
        let paginas: number;
        do {
          const union = consulta === '' ? '?' : '&';
          const r = await e.pedir(
            cuenta,
            'GET',
            `/api/solicitudes${consulta}${union}pagina=${pagina}`,
          );
          assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
          const cuerpo = r.cuerpo as unknown as PaginaSolicitudes;
          todos.push(...cuerpo.solicitudes.map((s) => s.id));
          paginas = cuerpo.paginas;
          pagina += 1;
        } while (pagina <= paginas);
        return todos;
      };
      const deAnaIds = await ids(ana);
      assert.ok(deAnaIds.includes(deAna));
      assert.ok(!deAnaIds.includes(deBeto));
      const deBetoIds = await ids(beto);
      assert.ok(deBetoIds.includes(deBeto));
      assert.ok(!deBetoIds.includes(deAna));
      for (const staff of [encargado, admin]) {
        const todas = await ids(staff, '?estado=en_revision');
        assert.ok(todas.includes(deAna) && todas.includes(deBeto));
      }
      // Quien no tiene persona no ve nada, y no es un error.
      const vacia = await e.pedir(sinPersona, 'GET', '/api/solicitudes');
      assert.equal(vacia.estado, 200);
      assert.deepEqual((vacia.cuerpo as { solicitudes: unknown[] }).solicitudes, []);
    });

    test('filtra por estado, trae conteos y pagina', async () => {
      const cuenta = await e.nuevaCuenta('usuario');
      const aprobada = idDe(await pedirEquipo(cuenta, await e.crearEquipo()));
      const rechazada = idDe(await pedirEquipo(cuenta, await e.crearEquipo()));
      idDe(await pedirEquipo(cuenta, await e.crearEquipo()));
      assert.equal(
        (await e.pedir(encargado, 'POST', `/api/solicitudes/${aprobada}/aprobar`, {})).estado,
        200,
      );
      assert.equal(
        (
          await e.pedir(encargado, 'POST', `/api/solicitudes/${rechazada}/rechazar`, {
            respuesta: 'No',
          })
        ).estado,
        200,
      );

      const todas = (await e.pedir(cuenta, 'GET', '/api/solicitudes'))
        .cuerpo as unknown as PaginaSolicitudes;
      assert.equal(todas.total, 3);
      assert.deepEqual(todas.conteos, { enRevision: 1, aprobadas: 1, rechazadas: 1 });
      // Primero lo que espera respuesta.
      assert.equal(todas.solicitudes[0].estado, 'en_revision');
      for (const [estado, cuantas] of [
        ['en_revision', 1],
        ['aprobada', 1],
        ['rechazada', 1],
      ] as const) {
        const r = (await e.pedir(cuenta, 'GET', `/api/solicitudes?estado=${estado}`))
          .cuerpo as unknown as PaginaSolicitudes;
        assert.equal(r.total, cuantas, estado);
        assert.ok(r.solicitudes.every((s: { estado: string }) => s.estado === estado));
      }
      // La página que pasa del final devuelve la última.
      const lejos = (await e.pedir(cuenta, 'GET', '/api/solicitudes?pagina=99'))
        .cuerpo as unknown as PaginaSolicitudes;
      assert.equal(lejos.pagina, 1);
      assert.equal(lejos.paginas, 1);
    });

    test('un filtro o una página inválidos son 400; sin sesión 401', async () => {
      assert.equal((await e.pedir(ana, 'GET', '/api/solicitudes?estado=otro')).estado, 400);
      assert.equal((await e.pedir(ana, 'GET', '/api/solicitudes?pagina=0')).estado, 400);
      assert.equal((await e.pedir(ana, 'GET', '/api/solicitudes?pagina=abc')).estado, 400);
      assert.equal((await e.pedir(null, 'GET', '/api/solicitudes')).estado, 401);
    });
  });

  describe('aprobar y rechazar', () => {
    test('aprobar un equipo crea el préstamo y deja el equipo prestado, todo junto', async () => {
      const equipoId = await e.crearEquipo();
      const id = idDe(await pedirEquipo(ana, equipoId, { fechaDesde: dia(0), fechaHasta: dia(6) }));
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {
        respuesta: 'Recógelo en bodega',
      });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      const cuerpo = r.cuerpo as { solicitud: Solicitud; prestamoId: number };
      assert.equal(cuerpo.solicitud.estado, 'aprobada');
      assert.equal(cuerpo.solicitud.respuesta, 'Recógelo en bodega');
      assert.ok(cuerpo.solicitud.respondidaEn);
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.PRESTADO);

      const { rows } = await e.pool.query(
        `select persona_id, registrado_por, fecha_salida::text as salida,
                fecha_prevista::text as prevista, nota, fecha_devolucion
           from prestamo where id = $1`,
        [cuerpo.prestamoId],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].persona_id, ana.personaId);
      assert.equal(rows[0].registrado_por, encargado.id);
      assert.equal(rows[0].salida, dia(0));
      assert.equal(rows[0].prevista, dia(6));
      assert.equal(rows[0].nota, 'Para la clase');
      assert.equal(rows[0].fecha_devolucion, null);
      assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 1);
    });

    test('una fecha de inicio futura se respeta como salida del préstamo', async () => {
      // El mayor entre la fecha pedida y hoy: una fecha futura se respeta.
      const equipoId = await e.crearEquipo();
      const id = idDe(await pedirEquipo(ana, equipoId, { fechaDesde: dia(3), fechaHasta: dia(9) }));
      const r = await e.pedir(admin, 'POST', `/api/solicitudes/${id}/aprobar`);
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      const { rows } = await e.pool.query(
        `select fecha_salida::text as salida, fecha_prevista::text as prevista
           from prestamo where equipo_id = $1`,
        [equipoId],
      );
      assert.deepEqual(rows[0], { salida: dia(3), prevista: dia(9) });
      // Una solicitud en revisión no aparta nada, pero al aprobarla el equipo pasa a «prestado».
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.PRESTADO);
    });

    test('aprobar un equipo que ya no está disponible: 409 con el motivo y sigue en revisión', async () => {
      for (const estado of [
        EstadoEquipo.PRESTADO,
        EstadoEquipo.EN_MANTENIMIENTO,
        EstadoEquipo.DE_BAJA,
      ]) {
        const equipoId = await e.crearEquipo();
        const id = idDe(await pedirEquipo(ana, equipoId));
        await fijarEstado(e.pool, equipoId, estado);
        const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
        assert.equal(r.estado, 409, estado);
        assert.equal(r.cuerpo?.codigo, 'EQUIPO_NO_DISPONIBLE');
        assert.match(String(r.cuerpo?.error), /ya no está disponible/);
        assert.equal(await e.prestamosDelEquipo(equipoId), 0);
        asertarEstado(await e.estadoDelEquipo(equipoId), estado);
        const { rows } = await e.pool.query(`select estado from solicitud where id = $1`, [id]);
        assert.equal(rows[0].estado, 'en_revision');
        assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 0);
        // El encargado puede rechazarla explicando.
        const rechazo = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/rechazar`, {
          respuesta: 'Ya no está disponible',
        });
        assert.equal(rechazo.estado, 200);
      }
    });

    test('aprobar cuando la fecha final ya pasó: 409 (nunca 500) y sigue en revisión', async () => {
      const equipoId = await e.crearEquipo();
      const id = idDe(await pedirEquipo(ana, equipoId, { fechaDesde: dia(0), fechaHasta: dia(1) }));
      // Pasaron los días: la fecha final es anterior a hoy (viola prestamo_fechas_ck si se creara).
      await e.pool.query(
        `update solicitud set fecha_desde = $2::date, fecha_hasta = $3::date where id = $1`,
        [id, dia(-6), dia(-2)],
      );
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(r.estado, 409, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo?.codigo, 'FECHAS_VENCIDAS');
      assert.equal(await e.prestamosDelEquipo(equipoId), 0);
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.DISPONIBLE);

      // Igual si la fecha final es hoy: la salida sería hoy y la fecha prevista debe ser posterior.
      await e.pool.query(`update solicitud set fecha_hasta = $2::date where id = $1`, [id, dia(0)]);
      const hoy = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(hoy.estado, 409);
      assert.equal(hoy.cuerpo?.codigo, 'FECHAS_VENCIDAS');
    });

    test('aprobar un equipo con una devolución posterior a la salida: 409', async () => {
      const equipoId = await e.crearEquipo();
      const id = idDe(await pedirEquipo(ana, equipoId));
      // Un préstamo anterior se devolvió «mañana» (zona horaria de quien registró): la nueva salida
      // de hoy quedaría antes de esa devolución.
      await e.pool.query(
        `insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista,
                               fecha_devolucion, devolucion_registrada_por)
         values ($1, $2, $3, $4::date, $5::date, $6::date, $3)`,
        [equipoId, beto.personaId, encargado.id, dia(-3), dia(5), dia(1)],
      );
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(r.estado, 409, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo?.codigo, 'DEVUELTO_DESPUES');
      assert.equal(await e.prestamosDelEquipo(equipoId), 1);
    });

    test('aprobar más tiempo mueve la fecha prevista y deja corregir_fecha y aprobar_solicitud', async () => {
      const prestamo = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      const creada = await e.pedir(ana, 'POST', '/api/solicitudes', {
        tipo: 'mas_tiempo',
        prestamoId: prestamo.id,
        fechaHasta: dia(10),
        motivo: 'Más tiempo',
      });
      const id = idDe(creada);
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      const cuerpo = r.cuerpo as { solicitud: Solicitud; prestamoId: unknown };
      assert.equal(cuerpo.solicitud.estado, 'aprobada');
      assert.equal(cuerpo.solicitud.prestamo?.fechaPrevista, dia(10));
      assert.equal(cuerpo.prestamoId, null);

      const { rows } = await e.pool.query(
        `select fecha_prevista::text as prevista from prestamo where id = $1`,
        [prestamo.id],
      );
      assert.equal(rows[0].prevista, dia(10));
      assert.equal(await e.prestamosDelEquipo(prestamo.equipoId), 1);
      assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 1);
      const fila = await e.pool.query(
        `select usuario_id, datos from auditoria where accion = 'corregir_fecha' and registro_id = $1`,
        [prestamo.id],
      );
      assert.equal(fila.rows.length, 1);
      assert.equal(fila.rows[0].usuario_id, encargado.id);
      assert.deepEqual(fila.rows[0].datos.fecha_prevista, { antes: dia(3), despues: dia(10) });
    });

    test('aprobar más tiempo de un préstamo ya devuelto: 409 y sigue en revisión', async () => {
      const prestamo = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      const id = idDe(
        await e.pedir(ana, 'POST', '/api/solicitudes', {
          tipo: 'mas_tiempo',
          prestamoId: prestamo.id,
          fechaHasta: dia(10),
          motivo: 'Más tiempo',
        }),
      );
      await e.pool.query(
        `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = registrado_por
          where id = $1`,
        [prestamo.id, dia(0)],
      );
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.codigo, 'PRESTAMO_DEVUELTO');
      const { rows } = await e.pool.query(
        `select s.estado, p.fecha_prevista::text as prevista
           from solicitud s join prestamo p on p.id = s.prestamo_id where s.id = $1`,
        [id],
      );
      assert.deepEqual(rows[0], { estado: 'en_revision', prevista: dia(3) });
      assert.equal(await e.contarAuditoria('corregir_fecha', prestamo.id), 0);
    });

    test('aprobar más tiempo cuando el vencimiento ya pasó de lo pedido: 409', async () => {
      const prestamo = await e.prestar(ana.personaId as number, { prevista: dia(3) });
      const id = idDe(
        await e.pedir(ana, 'POST', '/api/solicitudes', {
          tipo: 'mas_tiempo',
          prestamoId: prestamo.id,
          fechaHasta: dia(10),
          motivo: 'Más tiempo',
        }),
      );
      // Mientras tanto el encargado corrigió el préstamo a una fecha más lejana que la pedida.
      await e.pool.query(`update prestamo set fecha_prevista = $2::date where id = $1`, [
        prestamo.id,
        dia(20),
      ]);
      const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(r.estado, 409);
      assert.equal(r.cuerpo?.codigo, 'FECHA_NO_POSTERIOR');
      const { rows } = await e.pool.query(
        `select fecha_prevista::text as prevista from prestamo where id = $1`,
        [prestamo.id],
      );
      assert.equal(rows[0].prevista, dia(20));
    });

    test('rechazar exige la respuesta, la guarda y deja rechazar_solicitud', async () => {
      const equipoId = await e.crearEquipo();
      const id = idDe(await pedirEquipo(ana, equipoId));
      for (const cuerpo of [
        {},
        { respuesta: '   ' },
        { respuesta: 'a'.repeat(501) },
        { respuesta: 5 },
      ]) {
        const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/rechazar`, cuerpo);
        assert.equal(r.estado, 400, JSON.stringify(cuerpo));
      }
      const r = await e.pedir(admin, 'POST', `/api/solicitudes/${id}/rechazar`, {
        respuesta: '  Está reservado  ',
      });
      assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
      const solicitud = (r.cuerpo as { solicitud: Solicitud }).solicitud;
      assert.equal(solicitud.estado, 'rechazada');
      assert.equal(solicitud.respuesta, 'Está reservado');
      assert.equal(await e.prestamosDelEquipo(equipoId), 0);
      asertarEstado(await e.estadoDelEquipo(equipoId), EstadoEquipo.DISPONIBLE);
      assert.equal(await e.contarAuditoria('rechazar_solicitud', id), 1);
    });

    test('responder dos veces: la segunda recibe 409 y no cambia nada', async () => {
      const id = idDe(await pedirEquipo(ana, await e.crearEquipo()));
      assert.equal(
        (await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/rechazar`, { respuesta: 'No' }))
          .estado,
        200,
      );
      const otraVez = await e.pedir(admin, 'POST', `/api/solicitudes/${id}/rechazar`, {
        respuesta: 'Otra',
      });
      assert.equal(otraVez.estado, 409);
      assert.equal(otraVez.cuerpo?.codigo, 'YA_RESPONDIDA');
      const aprobar = await e.pedir(admin, 'POST', `/api/solicitudes/${id}/aprobar`, {});
      assert.equal(aprobar.estado, 409);
      assert.equal(aprobar.cuerpo?.codigo, 'YA_RESPONDIDA');
      const { rows } = await e.pool.query(`select estado, respuesta from solicitud where id = $1`, [
        id,
      ]);
      assert.deepEqual(rows[0], { estado: 'rechazada', respuesta: 'No' });
      assert.equal(await e.contarAuditoria('rechazar_solicitud', id), 1);
      assert.equal(await e.contarAuditoria('aprobar_solicitud', id), 0);
    });

    test('una solicitud que no existe: 404; un id imposible también', async () => {
      for (const accion of ['aprobar', 'rechazar']) {
        for (const id of ['2000000000', '0', 'abc']) {
          const r = await e.pedir(encargado, 'POST', `/api/solicitudes/${id}/${accion}`, {
            respuesta: 'x',
          });
          assert.equal(r.estado, 404, `${accion} ${id}`);
        }
      }
    });

    test('un usuario no responde ni sus propias solicitudes (403); sin sesión 401', async () => {
      const id = idDe(await pedirEquipo(ana, await e.crearEquipo()));
      for (const accion of ['aprobar', 'rechazar']) {
        const ruta = `/api/solicitudes/${id}/${accion}`;
        assert.equal((await e.pedir(ana, 'POST', ruta, { respuesta: 'x' })).estado, 403);
        assert.equal((await e.pedir(beto, 'POST', ruta, { respuesta: 'x' })).estado, 403);
        assert.equal((await e.pedir(null, 'POST', ruta, { respuesta: 'x' })).estado, 401);
      }
      const { rows } = await e.pool.query(`select estado from solicitud where id = $1`, [id]);
      assert.equal(rows[0].estado, 'en_revision');
    });
  });
});
