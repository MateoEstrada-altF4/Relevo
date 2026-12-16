import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { EstadoEquipo } from '../../src/equipos/modelo.ts';
import type {
  MiAviso,
  MiPrestamo,
  PaginaMisPrestamos,
} from '../../src/solicitudes/lecturaUsuario.ts';
import { revisar } from '../../src/revision/revisar.ts';
import { crearEntorno, dia } from '../ayudasSolicitudes.ts';
import type { Cuenta, Entorno } from '../ayudasSolicitudes.ts';
import { borrarCorridasDePrueba } from '../ayudasRevision.ts';

// Lo que el rol usuario puede leer: sus préstamos, sus avisos y los equipos que puede pedir. Cada
// cosa es solo de la persona de la cuenta.
describe('lectura del usuario: mis préstamos, mis avisos y equipos disponibles', () => {
  let e: Entorno;
  let ana: Cuenta;
  let beto: Cuenta;
  let encargado: Cuenta;
  const ejecuciones: number[] = [];

  before(async () => {
    e = await crearEntorno('lectura');
    ana = await e.nuevaCuenta('usuario');
    beto = await e.nuevaCuenta('usuario');
    encargado = await e.nuevaCuenta('encargado');
  });
  // Los avisos de las corridas caen con los préstamos; después se borran las corridas.
  after(() => e.cerrar(() => borrarCorridasDePrueba(e.pool, ejecuciones)));

  test('mis préstamos: solo los de la persona de la cuenta, con su estado y sin datos internos', async () => {
    const persona = ana.personaId as number;
    const activo = await e.prestar(persona, { salida: dia(-2), prevista: dia(5) });
    const vencido = await e.prestar(persona, { salida: dia(-10), prevista: dia(-4) });
    const devuelto = await e.prestar(persona, { salida: dia(-10), prevista: dia(-3) });
    await e.pool.query(
      `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = registrado_por,
              observaciones_devolucion = 'Todo bien' where id = $1`,
      [devuelto.id, dia(-5)],
    );
    const ajeno = await e.prestar(beto.personaId as number);

    const r = await e.pedir(ana, 'GET', '/api/mis-prestamos');
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    const cuerpo = r.cuerpo as unknown as PaginaMisPrestamos;
    const por = new Map(cuerpo.prestamos.map((p) => [p.id, p]));
    const propio = (id: number) => por.get(id) as MiPrestamo;
    assert.ok(!por.has(ajeno.id), 'no ve el préstamo de otra persona');
    assert.equal(propio(activo.id).estado, 'activo');
    assert.equal(propio(vencido.id).estado, 'vencido');
    assert.ok(propio(vencido.id).diasDeRetraso >= 3);
    assert.equal(propio(devuelto.id).estado, 'devuelto');
    // El texto que escribe el personal al devolver NO se le muestra a la persona.
    assert.ok(!('observacionesDevolucion' in propio(devuelto.id)));
    assert.equal(propio(activo.id).equipo.id, activo.equipoId);
    assert.deepEqual(cuerpo.conteos, { activos: 1, vencidos: 1, devueltos: 1 });
    assert.equal(cuerpo.total, 3);
    // Primero los abiertos (el que vence antes), luego los devueltos.
    assert.deepEqual(
      cuerpo.prestamos.map((p: { id: number }) => p.id),
      [vencido.id, activo.id, devuelto.id],
    );
    // Nada interno: ni quién lo registró ni datos de la persona.
    const claves = Object.keys(propio(activo.id)).sort();
    for (const interno of ['registradoPor', 'persona', 'nota', 'observacionesDevolucion']) {
      assert.ok(!claves.includes(interno), `${interno} no debe salir: ${claves.join()}`);
    }
  });

  test('mis préstamos marca cuál ya tiene una solicitud de más tiempo en revisión', async () => {
    const cuenta = await e.nuevaCuenta('usuario');
    const prestamo = await e.prestar(cuenta.personaId as number, { prevista: dia(3) });
    const antes = (await e.pedir(cuenta, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(antes.prestamos[0].conSolicitudPendiente, false);
    const creada = await e.pedir(cuenta, 'POST', '/api/solicitudes', {
      tipo: 'mas_tiempo',
      prestamoId: prestamo.id,
      fechaHasta: dia(9),
      motivo: 'Más tiempo',
    });
    assert.equal(creada.estado, 201);
    const despues = (await e.pedir(cuenta, 'GET', '/api/mis-prestamos'))
      .cuerpo as unknown as PaginaMisPrestamos;
    assert.equal(despues.prestamos[0].conSolicitudPendiente, true);
  });

  test('una cuenta sin préstamos ni persona recibe listas vacías, no un error', async () => {
    const sinPersona = await e.nuevaCuenta('usuario', false);
    const prestamos = await e.pedir(sinPersona, 'GET', '/api/mis-prestamos');
    assert.equal(prestamos.estado, 200);
    assert.deepEqual((prestamos.cuerpo as unknown as PaginaMisPrestamos).prestamos, []);
    assert.equal((prestamos.cuerpo as unknown as PaginaMisPrestamos).paginas, 1);
    const avisos = await e.pedir(sinPersona, 'GET', '/api/mis-avisos');
    assert.deepEqual(avisos.cuerpo, { avisos: [], total: 0 });
  });

  test('mis préstamos: página inválida 400; encargado y administrador 403; sin sesión 401', async () => {
    assert.equal((await e.pedir(ana, 'GET', '/api/mis-prestamos?pagina=0')).estado, 400);
    assert.equal((await e.pedir(encargado, 'GET', '/api/mis-prestamos')).estado, 403);
    assert.equal((await e.pedir(encargado, 'GET', '/api/mis-avisos')).estado, 403);
    assert.equal((await e.pedir(null, 'GET', '/api/mis-prestamos')).estado, 401);
    assert.equal((await e.pedir(null, 'GET', '/api/mis-avisos')).estado, 401);
  });

  test('mis avisos: los de sus préstamos vencidos, no los de otra persona ni los ya atendidos', async () => {
    const persona = ana.personaId as number;
    const vencido = await e.prestar(persona, { salida: dia(-10), prevista: dia(-4) });
    const alDia = await e.prestar(persona, { salida: dia(-2), prevista: dia(5) });
    const ajeno = await e.prestar(beto.personaId as number, {
      salida: dia(-10),
      prevista: dia(-4),
    });
    const corregido = await e.prestar(persona, { salida: dia(-10), prevista: dia(-4) });
    ejecuciones.push((await revisar(e.pool)).ejecucionId);

    const lista = async (cuenta: Cuenta) =>
      ((await e.pedir(cuenta, 'GET', '/api/mis-avisos')).cuerpo as unknown as { avisos: MiAviso[] })
        .avisos;
    const deAna = await lista(ana);
    const ids = deAna.map((a) => a.prestamoId);
    assert.ok(ids.includes(vencido.id) && ids.includes(corregido.id));
    assert.ok(!ids.includes(alDia.id) && !ids.includes(ajeno.id));
    assert.ok(deAna.find((a) => a.prestamoId === vencido.id)!.diasDeRetraso >= 3);
    assert.equal(deAna.find((a) => a.prestamoId === vencido.id)!.equipo.id, vencido.equipoId);
    assert.ok((await lista(beto)).some((a) => a.prestamoId === ajeno.id));
    assert.ok(!(await lista(beto)).some((a) => a.prestamoId === vencido.id));

    // Un aviso deja de salir cuando ya no es verdad: se devolvió, o se alargó el plazo.
    await e.pool.query(
      `update prestamo set fecha_devolucion = $2::date, devolucion_registrada_por = registrado_por
        where id = $1`,
      [vencido.id, dia(0)],
    );
    await e.pool.query(`update prestamo set fecha_prevista = $2::date where id = $1`, [
      corregido.id,
      dia(8),
    ]);
    const despues = (await lista(ana)).map((a) => a.prestamoId);
    assert.ok(!despues.includes(vencido.id) && !despues.includes(corregido.id));
  });

  test('equipos disponibles: solo los que se pueden pedir y solo tipo y número', async () => {
    const libre = await e.crearEquipo();
    const prestado = await e.crearEquipo(EstadoEquipo.PRESTADO);
    const mantenimiento = await e.crearEquipo(EstadoEquipo.EN_MANTENIMIENTO);
    const deBaja = await e.crearEquipo(EstadoEquipo.DE_BAJA);
    for (const cuenta of [ana, encargado]) {
      const r = await e.pedir(cuenta, 'GET', '/api/equipos/disponibles');
      assert.equal(r.estado, 200);
      const equipos = (r.cuerpo as { equipos: Array<Record<string, unknown>> }).equipos;
      const ids = equipos.map((x) => x.id);
      assert.ok(ids.includes(libre));
      for (const otro of [prestado, mantenimiento, deBaja]) assert.ok(!ids.includes(otro));
      for (const equipo of equipos) {
        assert.deepEqual(Object.keys(equipo).sort(), ['id', 'numero', 'tipo']);
      }
    }
    assert.equal((await e.pedir(null, 'GET', '/api/equipos/disponibles')).estado, 401);
    // "disponibles" no se toma por un id: el detalle de un equipo sigue cerrado al usuario.
    assert.equal((await e.pedir(ana, 'GET', `/api/equipos/${libre}`)).estado, 403);
  });
});
