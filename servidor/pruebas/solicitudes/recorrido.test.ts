import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { PaginaSolicitudes } from '../../src/solicitudes/datos.ts';
import type { PaginaMisPrestamos } from '../../src/solicitudes/lecturaUsuario.ts';
import { crearEntorno, dia } from '../ayudasSolicitudes.ts';
import type { Cuenta, Entorno } from '../ayudasSolicitudes.ts';

// El recorrido completo, solo por la API y con la base real: ver lo disponible, pedir un equipo, que
// el encargado lo vea y lo apruebe, que el usuario lo vea en sus préstamos, pedir más tiempo, que
// lo apruebe, devolverlo, y una solicitud rechazada con su explicación.
describe('recorrido completo de una solicitud', () => {
  let e: Entorno;
  let ana: Cuenta;
  let encargado: Cuenta;
  let admin: Cuenta;

  before(async () => {
    e = await crearEntorno('recorrido');
    ana = await e.nuevaCuenta('usuario');
    encargado = await e.nuevaCuenta('encargado');
    admin = await e.nuevaCuenta('administrador');
  });
  after(() => e.cerrar());

  test('del equipo disponible a la devolución, con un rechazo en medio', async () => {
    const equipoId = await e.crearEquipo();
    const otroEquipoId = await e.crearEquipo();

    // 1. El usuario ve los equipos disponibles y pide uno.
    const disponibles = (await e.pedir(ana, 'GET', '/api/equipos/disponibles')).cuerpo as {
      equipos: Array<{ id: number }>;
    };
    assert.ok(disponibles.equipos.some((x) => x.id === equipoId));
    const creada = await e.pedir(ana, 'POST', '/api/solicitudes', {
      tipo: 'equipo',
      equipoId,
      fechaDesde: dia(0),
      fechaHasta: dia(5),
      motivo: 'Clase de robótica',
    });
    assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
    const solicitudId = (creada.cuerpo as { solicitud: { id: number } }).solicitud.id;

    // 2. El encargado la ve en la bandeja con su contador.
    const bandeja = (await e.pedir(encargado, 'GET', '/api/solicitudes?estado=en_revision'))
      .cuerpo as unknown as PaginaSolicitudes;
    assert.ok(bandeja.solicitudes.some((s: { id: number }) => s.id === solicitudId));
    assert.ok(bandeja.conteos.enRevision >= 1);
    // Aún sin préstamo: pedir no aparta nada.
    assert.equal((await e.pedir(ana, 'GET', '/api/mis-prestamos')).cuerpo?.total, 0);

    // 3. Lo aprueba: nace el préstamo y el equipo sale de los disponibles.
    const aprobada = await e.pedir(encargado, 'POST', `/api/solicitudes/${solicitudId}/aprobar`, {
      respuesta: 'Pásalo a recoger',
    });
    assert.equal(aprobada.estado, 200, JSON.stringify(aprobada.cuerpo));
    const prestamoId = (aprobada.cuerpo as { prestamoId: number }).prestamoId;
    const despues = (await e.pedir(ana, 'GET', '/api/equipos/disponibles')).cuerpo as {
      equipos: Array<{ id: number }>;
    };
    assert.ok(!despues.equipos.some((x) => x.id === equipoId));

    // 4. El usuario lo ve en sus préstamos y su solicitud, aprobada con la respuesta.
    const mios = (await e.pedir(ana, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(mios.total, 1);
    assert.equal(mios.prestamos[0].id, prestamoId);
    assert.equal(mios.prestamos[0].estado, 'activo');
    assert.equal(mios.prestamos[0].fechaPrevista, dia(5));
    const suyas = (await e.pedir(ana, 'GET', '/api/solicitudes'))
      .cuerpo as unknown as PaginaSolicitudes;
    assert.equal(suyas.solicitudes[0].estado, 'aprobada');
    assert.equal(suyas.solicitudes[0].respuesta, 'Pásalo a recoger');
    // El encargado también ve ese préstamo en el flujo de siempre.
    const visto = await e.pedir(encargado, 'GET', `/api/prestamos/${prestamoId}`);
    assert.equal(visto.estado, 200);
    assert.equal(
      (visto.cuerpo as unknown as { prestamo: { registradoPor: string } }).prestamo.registradoPor,
      'Cuenta de prueba',
    );

    // 5. Pide más tiempo; el encargado lo aprueba y la fecha prevista se mueve.
    const masTiempo = await e.pedir(ana, 'POST', '/api/solicitudes', {
      tipo: 'mas_tiempo',
      prestamoId,
      fechaHasta: dia(12),
      motivo: 'El torneo se movió',
    });
    assert.equal(masTiempo.estado, 201, JSON.stringify(masTiempo.cuerpo));
    const enRevision = (await e.pedir(ana, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(enRevision.prestamos[0].conSolicitudPendiente, true);
    const masTiempoId = (masTiempo.cuerpo as { solicitud: { id: number } }).solicitud.id;
    assert.equal(
      (await e.pedir(admin, 'POST', `/api/solicitudes/${masTiempoId}/aprobar`, {})).estado,
      200,
    );
    const alargado = (await e.pedir(ana, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(alargado.prestamos[0].fechaPrevista, dia(12));
    assert.equal(alargado.prestamos[0].conSolicitudPendiente, false);

    // 6. Una solicitud rechazada deja su explicación a la vista del usuario.
    const rechazable = await e.pedir(ana, 'POST', '/api/solicitudes', {
      tipo: 'equipo',
      equipoId: otroEquipoId,
      fechaDesde: dia(1),
      fechaHasta: dia(3),
      motivo: 'Otro proyecto',
    });
    const rechazableId = (rechazable.cuerpo as { solicitud: { id: number } }).solicitud.id;
    assert.equal(
      (
        await e.pedir(encargado, 'POST', `/api/solicitudes/${rechazableId}/rechazar`, {
          respuesta: 'Está reservado para otro grupo',
        })
      ).estado,
      200,
    );
    const rechazadas = (await e.pedir(ana, 'GET', '/api/solicitudes?estado=rechazada'))
      .cuerpo as unknown as PaginaSolicitudes;
    assert.equal(rechazadas.total, 1);
    assert.equal(rechazadas.solicitudes[0].respuesta, 'Está reservado para otro grupo');
    const todas = (await e.pedir(ana, 'GET', '/api/solicitudes'))
      .cuerpo as unknown as PaginaSolicitudes;
    assert.deepEqual(todas.conteos, { enRevision: 0, aprobadas: 2, rechazadas: 1 });

    // 7. Se devuelve el equipo: el préstamo pasa a devuelto y el equipo vuelve a estar disponible.
    const devolucion = await e.pedir(encargado, 'POST', `/api/prestamos/${prestamoId}/devolucion`, {
      fechaDevolucion: dia(0),
      observaciones: 'Todo en orden',
    });
    assert.equal(devolucion.estado, 200, JSON.stringify(devolucion.cuerpo));
    const final = (await e.pedir(ana, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(final.prestamos[0].estado, 'devuelto');
    assert.equal(final.prestamos[0].observacionesDevolucion, 'Todo en orden');
    const libres = (await e.pedir(ana, 'GET', '/api/equipos/disponibles')).cuerpo as {
      equipos: Array<{ id: number }>;
    };
    assert.ok(libres.equipos.some((x) => x.id === equipoId));

    // 8. Todo quedó en la auditoría.
    assert.equal(await e.contarAuditoria('aprobar_solicitud', solicitudId), 1);
    assert.equal(await e.contarAuditoria('aprobar_solicitud', masTiempoId), 1);
    assert.equal(await e.contarAuditoria('rechazar_solicitud', rechazableId), 1);
    assert.equal(await e.contarAuditoria('corregir_fecha', prestamoId), 1);
  });
});
