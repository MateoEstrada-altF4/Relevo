import type { Sesion, UsuarioSesion } from './useSesion.ts';

// Lo que se ve según la sesión. Con sesión vigente es "con-sesion": a partir de ahí, qué
// pantalla se dibuja lo decide la dirección (React Router, ver App y navegacion.ts).
export type Pantalla =
  | { nombre: 'cargando' }
  | { nombre: 'login'; vencida: boolean }
  | { nombre: 'cambiar-password'; usuario: UsuarioSesion }
  | { nombre: 'con-sesion'; usuario: UsuarioSesion };

// Decidido en un solo lugar a partir de la sesión: sin sesión, el login; con contraseña
// temporal, el cambio obligatorio (sea cual sea el rol); si no, la aplicación. Es una función
// pura: se prueba con sesiones sueltas, sin React.
export function pantallaPara(sesion: Sesion): Pantalla {
  if (sesion.estado === 'cargando') return { nombre: 'cargando' };
  if (sesion.estado === 'sin-sesion') return { nombre: 'login', vencida: sesion.vencida === true };
  const { usuario } = sesion;
  if (sesion.debeCambiarPassword) return { nombre: 'cambiar-password', usuario };
  return { nombre: 'con-sesion', usuario };
}
