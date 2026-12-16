// Datos de demostración (Issue #17): deja la aplicación lista para enseñarla, con equipos y
// préstamos al día, vencidos y devueltos, mantenimiento, avisos, una solicitud pendiente y algo
// en la auditoría. Usa las mismas funciones que las rutas, así que cumple las mismas reglas.
//
// Solo carga sobre un inventario VACÍO y dentro de una transacción: nunca mezcla datos de ejemplo
// con datos reales, y si algo falla no queda nada a medias.
import type pg from 'pg';
import type { ConsultaBd } from './bd.ts';
import {
  crearEquipo,
  darDeBajaEquipo,
  enviarAMantenimiento,
  registrarMantenimiento,
} from './equipos/datos.ts';
import {
  corregirPrestamo,
  devolverPrestamo,
  eliminarPrestamo,
  registrarPrestamo,
} from './prestamos/datos.ts';
import { revisar } from './revision/revisar.ts';
import { DOMINIO_POR_DEFECTO } from './semilla.ts';
import { crearSolicitud } from './solicitudes/datos.ts';

export interface ResumenDemo {
  equipos: number;
  prestamos: number;
  avisos: number;
}

// La fecha (UTC, "AAAA-MM-DD") de hoy más o menos unos días: así la demostración se ve igual
// cualquier día que se cargue.
function dia(desdeHoy: number): string {
  return new Date(Date.now() + desdeHoy * 86_400_000).toISOString().slice(0, 10);
}

// Las funciones de datos no lanzan cuando una regla no se cumple: devuelven { problema }. Aquí
// eso es un error del propio script, y debe deshacer todo.
function exigir<T extends object>(resultado: T): Exclude<T, { problema: unknown }> {
  if ('problema' in resultado) {
    throw new Error(`No se pudieron cargar los datos: ${String(resultado.problema)}`);
  }
  return resultado as Exclude<T, { problema: unknown }>;
}

async function cargar(bd: ConsultaBd, dominio: string): Promise<ResumenDemo> {
  const { rows: cuentas } = await bd.query<{ rol: string; id: number; persona: string | null }>(
    `select r.nombre as rol, u.id, p.nombre as persona
       from usuario u
       join rol r on r.id = u.rol_id
       left join persona p on p.usuario_id = u.id
      where lower(u.email) = r.nombre || '@' || $1`,
    [dominio],
  );
  const cuenta = (rol: string) => cuentas.find((c) => c.rol === rol);
  const administrador = cuenta('administrador');
  const encargado = cuenta('encargado');
  const usuario = cuenta('usuario');
  if (!administrador || !encargado || !usuario?.persona) {
    throw new Error('Faltan las cuentas de desarrollo: corre antes "npm run bd:semilla".');
  }

  const { rows } = await bd.query('select 1 from equipo limit 1');
  if (rows.length > 0) {
    throw new Error(
      'La base ya tiene equipos: los datos de demostración solo se cargan sobre un inventario vacío.',
    );
  }

  const equipo = async (
    tipo: string,
    numeroSerie?: string,
    mantenimiento: { frecuenciaMantenimientoMeses?: number; proximoMantenimiento?: string } = {},
  ) => exigir(await crearEquipo(bd, { tipo, numeroSerie, ...mantenimiento })).equipo.id;

  const laptops = [
    await equipo('laptop', 'DL-5440-7Q2'),
    await equipo('laptop', 'DL-5440-8K1'),
    await equipo('laptop', 'LN-T14-3M9'),
    await equipo('laptop', 'LN-T14-4P2', {
      frecuenciaMantenimientoMeses: 6,
      proximoMantenimiento: dia(-3),
    }),
    await equipo('laptop', 'HP-840-1X7', { frecuenciaMantenimientoMeses: 6 }),
    await equipo('laptop', 'HP-840-2Z4'),
    await equipo('laptop', 'DL-3420-9B5'),
  ];
  const monitores = [
    await equipo('monitor', 'LG-24-0081'),
    await equipo('monitor', 'LG-24-0082'),
    await equipo('monitor', 'SM-27-1130'),
  ];
  const cables = [await equipo('cable'), await equipo('cable')];

  const prestar = async (
    equipoId: number,
    persona: string,
    salida: number,
    prevista: number,
    nota: string | null = null,
  ) =>
    exigir(
      await registrarPrestamo(
        bd,
        { equipoId, persona, fechaSalida: dia(salida), fechaPrevista: dia(prevista), nota },
        encargado.id,
      ),
    ).prestamo.id;
  const devolver = async (prestamoId: number, fecha: number) =>
    exigir(
      await devolverPrestamo(
        bd,
        prestamoId,
        { fechaDevolucion: dia(fecha), observaciones: null },
        encargado.id,
      ),
    );

  // Historial: préstamos ya devueltos.
  await devolver(await prestar(laptops[0], 'Sofía Herrera', -7, -5, 'Visita a cliente'), -5);
  await devolver(await prestar(laptops[4], 'Luis Gómez', -7, -3), -4);
  await devolver(await prestar(monitores[1], usuario.persona, -6, -2), -2);

  // Abiertos: al día, a punto de vencer y vencidos.
  await prestar(laptops[0], usuario.persona, -4, 10, 'Trabajo remoto');
  await prestar(laptops[1], usuario.persona, -6, -2, 'Capacitación');
  await prestar(laptops[2], 'Sofía Herrera', -7, -3, 'Feria de empleo');
  await prestar(monitores[0], 'Luis Gómez', -3, 1);
  const corregido = await prestar(cables[0], 'Diego Morales', -2, 12);

  // Mantenimiento: uno ya hecho y otro equipo que está en servicio.
  exigir(
    await registrarMantenimiento(bd, laptops[4], encargado.id, {
      fecha: dia(-4),
      descripcion: 'Cambio de batería y limpieza interna',
    }),
  );
  exigir(await enviarAMantenimiento(bd, laptops[6]));

  // Auditoría: una fecha corregida, un préstamo registrado por error y un equipo de baja.
  exigir(
    await corregirPrestamo(
      bd,
      corregido,
      { fechaPrevista: dia(15), motivo: 'Pidió unos días más' },
      encargado.id,
    ),
  );
  const equivocado = await prestar(laptops[5], 'Elena Castillo', 0, 7);
  const eliminado = await eliminarPrestamo(
    bd,
    equivocado,
    'Se escogió el equipo equivocado',
    encargado.id,
  );
  if (eliminado !== 'eliminado') exigir({ problema: eliminado });
  exigir(await darDeBajaEquipo(bd, monitores[1], administrador.id, 'Pantalla dañada'));

  const { avisosCreados } = await revisar(bd);
  exigir(
    await crearSolicitud(bd, usuario.id, {
      tipo: 'equipo',
      equipoId: monitores[2],
      fechaDesde: dia(2),
      fechaHasta: dia(6),
      motivo: 'Presentación con clientes',
    }),
  );

  const { rows: totales } = await bd.query<{ equipos: number; prestamos: number }>(
    `select (select count(*) from equipo)::int as equipos,
            (select count(*) from prestamo)::int as prestamos`,
  );
  return { ...totales[0], avisos: avisosCreados };
}

export async function cargarDemo(
  pool: pg.Pool,
  { dominio = DOMINIO_POR_DEFECTO }: { dominio?: string } = {},
): Promise<ResumenDemo> {
  const cliente = await pool.connect();
  try {
    await cliente.query('begin');
    const resumen = await cargar(cliente, dominio);
    await cliente.query('commit');
    return resumen;
  } catch (error) {
    await cliente.query('rollback');
    throw error;
  } finally {
    cliente.release();
  }
}
