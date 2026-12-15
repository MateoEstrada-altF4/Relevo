import type { ConsultaBd } from '../bd.ts';
import { ABORTO_A_PROPOSITO, codigoDe, VIOLACION_UNICA } from '../errores.ts';
import type { CambiosCuenta } from './validacion.ts';

export const ROLES = ['encargado', 'administrador', 'usuario'] as const;
export type Rol = (typeof ROLES)[number];

export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debeCambiarPassword: boolean;
  passwordHash: string;
}

// Fila tal como sale de PostgreSQL (columnas en minúsculas con guion bajo).
interface FilaUsuario {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debe_cambiar_password: boolean;
  password_hash: string;
}

const SELECT_USUARIO = `
  select u.id, u.nombre, u.email, r.nombre as rol, u.activo,
         u.debe_cambiar_password, u.password_hash
    from usuario u
    join rol r on r.id = u.rol_id`;

function aUsuario(fila: FilaUsuario): Usuario {
  return {
    id: fila.id,
    nombre: fila.nombre,
    email: fila.email,
    rol: fila.rol,
    activo: fila.activo,
    debeCambiarPassword: fila.debe_cambiar_password,
    passwordHash: fila.password_hash,
  };
}

// Busca por correo sin distinguir mayúsculas ni espacios sobrantes
// (el índice único de la base es sobre lower(email)).
export async function buscarPorEmail(bd: ConsultaBd, email: string): Promise<Usuario | null> {
  const { rows } = await bd.query<FilaUsuario>(`${SELECT_USUARIO} where lower(u.email) = $1`, [
    email.trim().toLowerCase(),
  ]);
  return rows[0] ? aUsuario(rows[0]) : null;
}

export async function buscarPorId(bd: ConsultaBd, id: number): Promise<Usuario | null> {
  const { rows } = await bd.query<FilaUsuario>(`${SELECT_USUARIO} where u.id = $1`, [id]);
  return rows[0] ? aUsuario(rows[0]) : null;
}

export async function registrarAcceso(bd: ConsultaBd, id: number): Promise<void> {
  await bd.query('update usuario set ultimo_acceso = now() where id = $1', [id]);
}

// Guarda la contraseña nueva y apaga la bandera de contraseña temporal.
export async function cambiarPassword(
  bd: ConsultaBd,
  id: number,
  passwordHash: string,
): Promise<void> {
  await bd.query(
    `update usuario
        set password_hash = $2, debe_cambiar_password = false, actualizado_en = now()
      where id = $1`,
    [id, passwordHash],
  );
}

// Crea una cuenta con contraseña temporal: la persona deberá cambiarla en su primer inicio de
// sesión. Devuelve null si el correo ya existe (el índice único es sobre lower(email), así que
// la base lo rechaza aunque dos peticiones lleguen al mismo tiempo) y 'persona-con-cuenta' si el
// rol es `usuario` y ya hay una persona con ese nombre ligada a OTRA cuenta.
//
// La cuenta, su rastro en la auditoría (`crear_cuenta`, con quién la creó) y, si el rol es
// `usuario`, su persona se guardan en UNA sola sentencia: o quedan todas o ninguna. El hash nunca
// se copia a la auditoría.
//
// Por qué la persona: un Usuario pide equipos y ve sus préstamos, y los préstamos cuelgan de una
// `persona`, no de una cuenta. Nada más crea la fila de `persona` ligada a la cuenta, así que se
// hace aquí. El nombre de la persona es único sin distinguir mayúsculas y puede existir ya (alguien
// a quien el encargado le prestó un equipo antes de tener cuenta): en ese caso se VINCULA en vez
// de duplicar. `on conflict … do update … where usuario_id is null` hace las tres cosas a la vez y
// es seguro si otra petición crea el mismo nombre al mismo tiempo: la que llega segunda espera a
// la primera y ve su resultado. Si esa persona ya tiene otra cuenta, el `do update` no toca nada y
// la sentencia se aborta a propósito (dividir entre cero), lo que deshace también la cuenta nueva.
export async function crearUsuario(
  bd: ConsultaBd,
  datos: { nombre: string; email: string; rol: Rol; passwordHash: string; creadoPor: number },
): Promise<Pick<Usuario, 'id' | 'nombre' | 'email' | 'rol'> | null | 'persona-con-cuenta'> {
  try {
    const { rows } = await bd.query<{ id: number }>(
      `with nueva as (
         insert into usuario (nombre, email, password_hash, rol_id, debe_cambiar_password)
         values ($1::text, $2::text, $3::text, (select id from rol where nombre = $4::text), true)
         returning id
       ),
       su_persona as (
         insert into persona (nombre, usuario_id)
         select $1::varchar, id from nueva where $4::text = 'usuario'
         on conflict ((lower(nombre))) do update set usuario_id = excluded.usuario_id
           where persona.usuario_id is null
         returning id
       ),
       rastro as (
         insert into auditoria (usuario_id, accion, registro_id, datos)
         select $5::int, 'crear_cuenta', id, jsonb_build_object('email', $2::text, 'rol', $4::text)
           from nueva
         returning registro_id as id
       )
       select id,
              1 / (case when $4::text <> 'usuario' or exists (select 1 from su_persona)
                        then 1 else 0 end) as persona_ok
         from rastro`,
      [datos.nombre, datos.email, datos.passwordHash, datos.rol, datos.creadoPor],
    );
    return { id: rows[0].id, nombre: datos.nombre, email: datos.email, rol: datos.rol };
  } catch (error) {
    if (codigoDe(error) === VIOLACION_UNICA) return null;
    if (codigoDe(error) === ABORTO_A_PROPOSITO) return 'persona-con-cuenta';
    throw error;
  }
}

// Una cuenta tal como la ve el administrador en la lista: sin el hash de la contraseña.
export interface CuentaDeLista {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debeCambiarPassword: boolean;
  // Instantes (TIMESTAMPTZ): viajan en UTC y el cliente los convierte al mostrarlos.
  ultimoAcceso: Date | null;
  creadoEn: Date;
}

interface FilaCuenta {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debe_cambiar_password: boolean;
  ultimo_acceso: Date | null;
  creado_en: Date;
}

const SELECT_CUENTA = `
  select u.id, u.nombre, u.email, r.nombre as rol, u.activo, u.debe_cambiar_password,
         u.ultimo_acceso, u.creado_en
    from usuario u
    join rol r on r.id = u.rol_id`;

function aCuenta(fila: FilaCuenta): CuentaDeLista {
  return {
    id: fila.id,
    nombre: fila.nombre,
    email: fila.email,
    rol: fila.rol,
    activo: fila.activo,
    debeCambiarPassword: fila.debe_cambiar_password,
    ultimoAcceso: fila.ultimo_acceso,
    creadoEn: fila.creado_en,
  };
}

// Todas las cuentas: primero los administradores, luego los encargados y los usuarios, y por
// nombre dentro de cada rol. No se pagina: una organización tiene decenas de cuentas, no miles.
export async function listarCuentas(bd: ConsultaBd): Promise<CuentaDeLista[]> {
  const { rows } = await bd.query<FilaCuenta>(
    `${SELECT_CUENTA}
      order by case r.nombre when 'administrador' then 0 when 'encargado' then 1 else 2 end,
               lower(u.nombre), u.id`,
  );
  return rows.map(aCuenta);
}

export async function buscarCuenta(bd: ConsultaBd, id: number): Promise<CuentaDeLista | null> {
  const { rows } = await bd.query<FilaCuenta>(`${SELECT_CUENTA} where u.id = $1`, [id]);
  return rows[0] ? aCuenta(rows[0]) : null;
}

export type ResultadoCambioCuenta =
  | { cuenta: CuentaDeLista }
  | { problema: 'no-existe' | 'ultimo-administrador' | 'persona-con-cuenta' };

// Cambia el rol y/o el estado de una cuenta en UNA sola sentencia, con su rastro en la auditoría
// (`cambiar_rol` con el rol de antes y el de después; `cambiar_estado_cuenta` con el estado nuevo).
// Un cambio que no cambia nada no deja rastro.
//
// Regla: el sistema nunca se queda sin un administrador activo. Comprobarlo con un select aparte
// no basta: dos PATCH simultáneos (uno quita a Ana, otro a Beto) verían cada uno «hay dos» y
// dejarían cero. Por eso la sentencia empieza bloqueando (`for update`) la cuenta objetivo y
// TODAS las de administradores activos, en orden de id (siempre el mismo, para que dos
// sentencias no se bloqueen entre sí). La segunda espera a la primera y, al seguir, ya ve los
// administradores que de verdad quedan. Todo sale de un solo `select … for update` para que el
// orden de los bloqueos no dependa de en qué orden ejecute PostgreSQL las partes del `with`.
//
// Pasar a alguien a `usuario` le crea (o vincula) su persona, igual que `crearUsuario`; si ya
// tiene otra cuenta, la sentencia se aborta y no cambia nada.
//
// El administrador no puede cambiar su propio rol ni desactivarse: eso lo decide la ruta, antes.
export async function cambiarCuenta(
  bd: ConsultaBd,
  id: number,
  cambios: CambiosCuenta,
  hechoPor: number,
): Promise<ResultadoCambioCuenta> {
  let existe: number;
  let bloqueado: boolean;
  try {
    const { rows } = await bd.query<{ existe: number; bloqueado: boolean }>(
      `with bloqueo as (
         select u.id, u.nombre, r.nombre as rol, u.activo
           from usuario u
           join rol r on r.id = u.rol_id
          where u.id = $1::int or (r.nombre = 'administrador' and u.activo)
          order by u.id
            for update of u
       ),
       objetivo as (
         select b.id, b.nombre, b.rol, b.activo,
                coalesce($2::text, b.rol) as rol_nuevo,
                coalesce($3::boolean, b.activo) as activo_nuevo
           from bloqueo b
          where b.id = $1::int
       ),
       cambio as (
         update usuario u
            set rol_id = (select id from rol where nombre = o.rol_nuevo),
                activo = o.activo_nuevo,
                actualizado_en = now()
           from objetivo o
          where u.id = o.id
            and (o.rol_nuevo <> o.rol or o.activo_nuevo <> o.activo)
            and not (o.rol = 'administrador' and o.activo
                     and (o.rol_nuevo <> 'administrador' or not o.activo_nuevo)
                     and (select count(*) from bloqueo
                           where rol = 'administrador' and activo) <= 1)
         returning u.id
       ),
       sin_persona as (
         select o.id, o.nombre
           from objetivo o
           join cambio c on c.id = o.id
          where o.rol_nuevo = 'usuario' and o.rol <> 'usuario'
            and not exists (select 1 from persona where usuario_id = o.id)
       ),
       su_persona as (
         insert into persona (nombre, usuario_id)
         select nombre::varchar, id from sin_persona
         on conflict ((lower(nombre))) do update set usuario_id = excluded.usuario_id
           where persona.usuario_id is null
         returning id
       ),
       rastro_rol as (
         insert into auditoria (usuario_id, accion, registro_id, datos)
         select $4::int, 'cambiar_rol', o.id,
                jsonb_build_object('antes', jsonb_build_object('rol', o.rol),
                                   'despues', jsonb_build_object('rol', o.rol_nuevo))
           from objetivo o
           join cambio c on c.id = o.id
          where o.rol_nuevo <> o.rol
         returning id
       ),
       rastro_estado as (
         insert into auditoria (usuario_id, accion, registro_id, datos)
         select $4::int, 'cambiar_estado_cuenta', o.id, jsonb_build_object('activo', o.activo_nuevo)
           from objetivo o
           join cambio c on c.id = o.id
          where o.activo_nuevo <> o.activo
         returning id
       )
       select (select count(*) from objetivo)::int as existe,
              exists (select 1 from objetivo o
                       where (o.rol_nuevo <> o.rol or o.activo_nuevo <> o.activo)
                         and not exists (select 1 from cambio)) as bloqueado,
              1 / (case when exists (select 1 from sin_persona)
                         and not exists (select 1 from su_persona)
                        then 0 else 1 end) as persona_ok`,
      [id, cambios.rol ?? null, cambios.activo ?? null, hechoPor],
    );
    existe = rows[0].existe;
    bloqueado = rows[0].bloqueado;
  } catch (error) {
    if (codigoDe(error) === ABORTO_A_PROPOSITO) return { problema: 'persona-con-cuenta' };
    throw error;
  }
  if (existe === 0) return { problema: 'no-existe' };
  if (bloqueado) return { problema: 'ultimo-administrador' };
  const cuenta = await buscarCuenta(bd, id);
  return cuenta ? { cuenta } : { problema: 'no-existe' };
}

// Las cuentas `usuario` que ya existían antes de que se creara su persona (ver crearUsuario) no
// la tienen. Crea o vincula la de cada una; devuelve cuántas quedaron arregladas y los nombres de
// las que no se pudieron (su nombre ya es de una persona con otra cuenta: hay que resolverlo a
// mano). Se puede repetir sin efecto. Lo usan el script `npm run bd:personas` (todas las cuentas) y
// la semilla, que pasa solo sus `correos` para no tocar cuentas ajenas.
export async function rellenarPersonasDeUsuarios(
  bd: ConsultaBd,
  correos?: string[],
): Promise<{ vinculadas: number; conflictos: string[] }> {
  const { rows } = await bd.query<{ nombre: string; vinculada: boolean }>(
    `with pendientes as (
       select u.id, u.nombre
         from usuario u
         join rol r on r.id = u.rol_id
        where r.nombre = 'usuario'
          and not exists (select 1 from persona p where p.usuario_id = u.id)
          and ($1::text[] is null or lower(u.email) = any($1::text[]))
     ),
     hechas as (
       insert into persona (nombre, usuario_id)
       select distinct on (lower(nombre)) nombre::varchar, id from pendientes
        order by lower(nombre), id
       on conflict ((lower(nombre))) do update set usuario_id = excluded.usuario_id
         where persona.usuario_id is null
       returning usuario_id
     )
     select p.nombre, exists (select 1 from hechas h where h.usuario_id = p.id) as vinculada
       from pendientes p`,
    [correos?.map((correo) => correo.toLowerCase()) ?? null],
  );
  return {
    vinculadas: rows.filter((fila) => fila.vinculada).length,
    conflictos: rows.filter((fila) => !fila.vinculada).map((fila) => fila.nombre),
  };
}
