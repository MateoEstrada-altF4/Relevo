import { fechaCorta } from './formato.ts';
import { hoyLocal } from './prestamos.ts';
import { LARGO_PASSWORD } from './useSesion.ts';
import type { Rol } from './useSesion.ts';

// Las cuentas del sistema (GET /api/usuarios, solo del administrador). Aquí vive lo que la
// pantalla necesita para contarlas con palabras y para revisar lo básico antes de enviar: sin
// React, para probarlo con valores sueltos. Quien decide de verdad es el servidor.

// Una cuenta tal como la devuelve el servidor. Los instantes llegan en UTC (ISO con «Z»).
export interface Cuenta {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  debeCambiarPassword: boolean;
  ultimoAcceso: string | null;
  creadoEn: string;
}

// Los roles que se pueden elegir, con lo que puede hacer cada uno (boceto 27).
export const ROLES_ELEGIBLES: { rol: Rol; descripcion: string }[] = [
  { rol: 'encargado', descripcion: 'Préstamos, devoluciones, mantenimiento y avisos.' },
  { rol: 'administrador', descripcion: 'Todo lo anterior, más equipos y cuentas.' },
  { rol: 'usuario', descripcion: 'Pide equipos y ve sus propios préstamos.' },
];

// Mismos límites que las columnas del servidor (servidor/src/auth/validacion.ts).
export const LARGO_MAX_NOMBRE = 100;
export const LARGO_MAX_EMAIL = 150;
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface DatosCuentaNueva {
  nombre: string;
  email: string;
  rol: Rol;
  passwordTemporal: string;
}

// El primer problema que se ve en el formulario de una cuenta nueva, o null si está bien. Es solo
// para avisar sin esperar al servidor, que repite todas las comprobaciones.
export function problemaDeCuentaNueva(datos: DatosCuentaNueva): string | null {
  if (datos.nombre.trim() === '') return 'Escribe el nombre completo';
  if (!FORMATO_EMAIL.test(datos.email.trim())) return 'El correo no es válido';
  if (
    datos.passwordTemporal.length < LARGO_PASSWORD.min ||
    datos.passwordTemporal.length > LARGO_PASSWORD.max
  ) {
    return `La contraseña temporal debe tener entre ${LARGO_PASSWORD.min} y ${LARGO_PASSWORD.max} caracteres`;
  }
  return null;
}

// Lo que se manda al crear: el nombre sin espacios sobrantes y el correo en minúsculas.
export function cuerpoDeCuentaNueva(datos: DatosCuentaNueva): DatosCuentaNueva {
  return {
    nombre: datos.nombre.trim(),
    email: datos.email.trim().toLowerCase(),
    rol: datos.rol,
    passwordTemporal: datos.passwordTemporal,
  };
}

export interface CambiosCuenta {
  rol?: Rol;
  activo?: boolean;
}

// Qué mandar al editar: solo lo que cambió. null si no cambió nada (el botón no hace nada).
export function cambiosDeCuenta(
  original: Pick<Cuenta, 'rol' | 'activo'>,
  elegido: { rol: Rol; activo: boolean },
): CambiosCuenta | null {
  const cambios: CambiosCuenta = {};
  if (elegido.rol !== original.rol) cambios.rol = elegido.rol;
  if (elegido.activo !== original.activo) cambios.activo = elegido.activo;
  return Object.keys(cambios).length > 0 ? cambios : null;
}

// «Hoy 08:12», «Ayer 16:40» o «12 oct» (con el año si no es el actual); «Nunca» si no ha entrado.
// El día y la hora son LOCALES de quien mira: la base guarda el instante en UTC y se convierte
// solo al mostrarlo.
export function textoUltimoAcceso(iso: string | null, ahora: Date = new Date()): string {
  if (iso === null) return 'Nunca';
  const momento = new Date(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  const hora = `${dos(momento.getHours())}:${dos(momento.getMinutes())}`;
  const dia = hoyLocal(momento);
  const hoy = hoyLocal(ahora);
  if (dia === hoy) return `Hoy ${hora}`;
  const ayer = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1);
  if (dia === hoyLocal(ayer)) return `Ayer ${hora}`;
  return fechaCorta(dia, momento.getFullYear() !== ahora.getFullYear());
}
