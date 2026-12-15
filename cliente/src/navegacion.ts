import type { NombreIcono } from './components/Iconos.tsx';
import type { Rol } from './useSesion.ts';

// Las secciones que existen. Es un tipo cerrado (no string) para que la lista de qué dibuja cada
// una (CONTENIDO, en App.tsx) tenga que nombrarlas todas: si se agrega una aquí y se olvida
// allí, TypeScript lo marca al compilar en vez de fallar al abrirla.
export type RutaSeccion =
  | '/auditoria'
  | '/avisos'
  | '/cuentas'
  | '/disponibles'
  | '/equipos'
  | '/inventario'
  | '/mis-avisos'
  | '/mis-equipos'
  | '/mis-prestamos'
  | '/mis-solicitudes'
  | '/prestamos'
  | '/revision'
  | '/solicitudes';

export interface Seccion {
  ruta: RutaSeccion;
  etiqueta: string;
  icono: NombreIcono;
}

// Las secciones de la barra lateral de cada rol, en orden. Es también la lista de lo que cada
// rol puede abrir: App solo crea rutas para estas secciones, así que una dirección de otro rol
// lleva al inicio. Quien decide de verdad los permisos sigue siendo el servidor.
export const SECCIONES: Record<Rol, Seccion[]> = {
  administrador: [
    { ruta: '/equipos', etiqueta: 'Equipos', icono: 'equipos' },
    { ruta: '/prestamos', etiqueta: 'Préstamos', icono: 'prestamos' },
    { ruta: '/avisos', etiqueta: 'Avisos', icono: 'alerta' },
    { ruta: '/cuentas', etiqueta: 'Cuentas', icono: 'personas' },
    { ruta: '/revision', etiqueta: 'Revisión diaria', icono: 'reloj' },
    { ruta: '/auditoria', etiqueta: 'Auditoría', icono: 'escudo' },
  ],
  encargado: [
    { ruta: '/prestamos', etiqueta: 'Préstamos', icono: 'prestamos' },
    { ruta: '/inventario', etiqueta: 'Inventario', icono: 'equipos' },
    { ruta: '/avisos', etiqueta: 'Avisos', icono: 'alerta' },
    { ruta: '/solicitudes', etiqueta: 'Solicitudes', icono: 'prestamos' },
  ],
  usuario: [
    { ruta: '/mis-equipos', etiqueta: 'Mis equipos', icono: 'equipos' },
    { ruta: '/disponibles', etiqueta: 'Disponibles', icono: 'filtros' },
    { ruta: '/mis-solicitudes', etiqueta: 'Mis solicitudes', icono: 'prestamos' },
    { ruta: '/mis-prestamos', etiqueta: 'Mis préstamos', icono: 'reloj' },
    { ruta: '/mis-avisos', etiqueta: 'Avisos', icono: 'campana' },
  ],
};

// Las rutas de avisos (la del personal y la del usuario): ahí va el contador de la barra lateral.
export const esRutaDeAvisos = (ruta: RutaSeccion): boolean =>
  ruta === '/avisos' || ruta === '/mis-avisos';

// Dónde empieza cada rol al entrar (o al abrir "/").
export function inicioDe(rol: Rol): RutaSeccion {
  switch (rol) {
    case 'administrador':
      return '/equipos';
    case 'encargado':
      return '/inventario';
    case 'usuario':
      return '/mis-equipos';
  }
}
