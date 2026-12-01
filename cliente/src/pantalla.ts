import type { Sesion, UsuarioSesion } from './useSesion.ts';

// Cada pantalla lleva lo que necesita para dibujarse: las que tienen sesión traen su usuario.
// Así App no tiene que volver a preguntar si la sesión está activa.
export type Pantalla =
  | { nombre: 'cargando' }
  | { nombre: 'login'; vencida: boolean }
  | { nombre: 'cambiar-password'; usuario: UsuarioSesion }
  | { nombre: 'equipos'; usuario: UsuarioSesion }
  | { nombre: 'inventario'; usuario: UsuarioSesion }
  | { nombre: 'estado'; usuario: UsuarioSesion };

// Qué pantalla se ve, decidido en un solo lugar a partir de la sesión: sin sesión, el login;
// con contraseña temporal, el cambio obligatorio (sea cual sea el rol); el administrador
// gestiona los equipos, el encargado consulta el inventario y el usuario ve el estado del
// servidor. Es una función pura: se prueba con sesiones sueltas, sin React.
export function pantallaPara(sesion: Sesion): Pantalla {
  if (sesion.estado === 'cargando') return { nombre: 'cargando' };
  if (sesion.estado === 'sin-sesion') return { nombre: 'login', vencida: sesion.vencida === true };
  const { usuario } = sesion;
  if (sesion.debeCambiarPassword) return { nombre: 'cambiar-password', usuario };
  switch (usuario.rol) {
    case 'administrador':
      return { nombre: 'equipos', usuario };
    case 'encargado':
      return { nombre: 'inventario', usuario };
    case 'usuario':
      return { nombre: 'estado', usuario };
  }
}
