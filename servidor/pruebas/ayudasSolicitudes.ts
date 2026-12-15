import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { crearApp } from '../src/app.ts';
import { crearPool } from '../src/bd.ts';
import { EstadoEquipo } from '../src/equipos/modelo.ts';
import { borrarUsuariosDePrueba, crearUsuarioDePrueba, TIPO_DE_PRUEBA } from './ayudas.ts';

const LIMITE_ALTO = { maximo: 1000, ventanaMs: 60_000 };

export interface Cuenta {
  id: number;
  cookie: string;
  // La persona ligada a la cuenta (solo las de rol usuario con persona).
  personaId: number | null;
}

export interface Respuesta {
  estado: number;
  cuerpo: Record<string, unknown> | null;
}

// "AAAA-MM-DD" de hoy más (o menos) unos días, en UTC: es el «hoy» con el que el servidor valida.
export const dia = (desdeHoy: number): string =>
  new Date(Date.now() + desdeHoy * 864e5).toISOString().slice(0, 10);

// Lo que comparten las pruebas de solicitudes: el servidor sobre la base real, las cuentas de cada
// rol con su sesión iniciada y creadores de equipos, personas y préstamos. node --test corre los
// archivos en paralelo sobre una base compartida: cada archivo trae su etiqueta, crea equipos con
// números altos al azar y borra solo lo suyo en `cerrar()`.
export async function crearEntorno(etiqueta: string) {
  const pool: pg.Pool = crearPool();
  const app = crearApp({ pool, limiteLogin: LIMITE_ALTO });
  let servidor!: Server;
  let url = '';
  await new Promise<void>((resolve) => {
    servidor = app.listen(0, () => {
      url = `http://localhost:${(servidor.address() as AddressInfo).port}`;
      resolve();
    });
  });
  const prefijoSerie = `prueba-${etiqueta}-`;
  const prefijoPersona = `Persona prueba ${etiqueta} `;

  async function entrar(email: string, password: string): Promise<string> {
    const r = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(r.status, 200);
    return (r.headers.getSetCookie()[0] ?? '').split(';')[0];
  }

  // Una cuenta del rol dado con la sesión iniciada. Un usuario, además, con su persona.
  async function nuevaCuenta(
    rol: 'usuario' | 'encargado' | 'administrador',
    conPersona = true,
  ): Promise<Cuenta> {
    const cuenta = await crearUsuarioDePrueba(pool, etiqueta, { rol });
    let personaId: number | null = null;
    if (rol === 'usuario' && conPersona) {
      const { rows } = await pool.query<{ id: number }>(
        `insert into persona (nombre, usuario_id) values ($1, $2) returning id`,
        [`${prefijoPersona}${randomUUID().slice(0, 8)}`, cuenta.id],
      );
      personaId = rows[0].id;
    }
    return { id: cuenta.id, cookie: await entrar(cuenta.email, cuenta.password), personaId };
  }

  async function pedir(
    cuenta: Cuenta | null,
    metodo: string,
    ruta: string,
    json?: unknown,
  ): Promise<Respuesta> {
    const headers: Record<string, string> = {};
    if (cuenta) headers.cookie = cuenta.cookie;
    if (json !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`${url}${ruta}`, {
      method: metodo,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? (JSON.parse(texto) as Respuesta['cuerpo']) : null };
  }

  async function crearEquipo(estado: EstadoEquipo = EstadoEquipo.DISPONIBLE): Promise<number> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into equipo (tipo_equipo_id, numero, numero_serie, estado, dado_de_baja_en)
       values ((select id from tipo_equipo where nombre = $1), $2, $3, $4::text,
               case when $4::text = $5::text then now() end)
       returning id`,
      [
        TIPO_DE_PRUEBA,
        randomInt(9_000_000, 2_000_000_000),
        `${prefijoSerie}${randomUUID().slice(0, 8)}`,
        estado,
        EstadoEquipo.DE_BAJA,
      ],
    );
    return rows[0].id;
  }

  // Un préstamo abierto de la persona, preparado por SQL (el equipo pasa a «prestado»).
  async function prestar(
    personaId: number,
    fechas: { salida?: string; prevista?: string } = {},
  ): Promise<{ id: number; equipoId: number }> {
    const equipoId = await crearEquipo(EstadoEquipo.PRESTADO);
    const registrador = await pool.query<{ id: number }>(
      `select id from usuario where email like $1 limit 1`,
      [`prueba-${etiqueta}-%@relevo.test`],
    );
    const { rows } = await pool.query<{ id: number }>(
      `insert into prestamo (equipo_id, persona_id, registrado_por, fecha_salida, fecha_prevista)
       values ($1, $2, $3, $4::date, $5::date) returning id`,
      [
        equipoId,
        personaId,
        registrador.rows[0].id,
        fechas.salida ?? dia(-1),
        fechas.prevista ?? dia(7),
      ],
    );
    return { id: rows[0].id, equipoId };
  }

  async function estadoDelEquipo(equipoId: number): Promise<string> {
    const { rows } = await pool.query<{ estado: string }>(
      `select estado from equipo where id = $1`,
      [equipoId],
    );
    return rows[0].estado;
  }

  async function prestamosDelEquipo(equipoId: number): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from prestamo where equipo_id = $1`,
      [equipoId],
    );
    return rows[0].n;
  }

  async function contarAuditoria(accion: string, registroId: number): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from auditoria where accion = $1 and registro_id = $2`,
      [accion, registroId],
    );
    return rows[0].n;
  }

  // Borra lo que crearon las pruebas, en el orden que piden las llaves foráneas.
  // `alTerminar` corre al final, con la base todavía abierta (por ejemplo, para borrar corridas de revisión).
  async function cerrar(alTerminar?: () => Promise<void>): Promise<void> {
    servidor.close();
    const personas = `select id from persona where nombre like '${prefijoPersona}%'`;
    const equipos = `select id from equipo where numero_serie like '${prefijoSerie}%'`;
    await pool.query(`delete from solicitud where persona_id in (${personas})`);
    await pool.query(`delete from solicitud where equipo_id in (${equipos})`);
    await pool.query(`delete from prestamo where equipo_id in (${equipos})`);
    await pool.query(`delete from prestamo where persona_id in (${personas})`);
    await pool.query(`delete from equipo where numero_serie like '${prefijoSerie}%'`);
    await pool.query(`delete from persona where nombre like '${prefijoPersona}%'`);
    await borrarUsuariosDePrueba(pool, etiqueta);
    await alTerminar?.();
    await pool.end();
  }

  return {
    pool,
    nuevaCuenta,
    pedir,
    crearEquipo,
    prestar,
    estadoDelEquipo,
    prestamosDelEquipo,
    contarAuditoria,
    cerrar,
  };
}

export type Entorno = Awaited<ReturnType<typeof crearEntorno>>;
