import type { Sesion } from './useSesion.ts';

export type Pantalla =
  'cargando' | 'login' | 'cambiar-password' | 'equipos' | 'inventario' | 'estado';

// Qué pantalla se ve, decidido en un solo lugar a partir de la sesión: sin sesión, el login;
// con contraseña temporal, el cambio obligatorio (sea cual sea el rol); el administrador
// gestiona los equipos, el encargado consulta el inventario y el usuario ve el estado del
// servidor. Es una función pura: se prueba con sesiones sueltas, sin React.
export function pantallaPara(sesion: Sesion): Pantalla {
  if (sesion.estado === 'cargando') return 'cargando';
  if (sesion.estado === 'sin-sesion') return 'login';
  if (sesion.debeCambiarPassword) return 'cambiar-password';
  switch (sesion.usuario.rol) {
    case 'administrador':
      return 'equipos';
    case 'encargado':
      return 'inventario';
    case 'usuario':
      return 'estado';
  }
}
