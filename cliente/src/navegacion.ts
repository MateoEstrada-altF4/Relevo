import type { NombreIcono } from './components/Iconos.tsx';
import type { Rol } from './useSesion.ts';

// Las secciones de la barra lateral de cada rol, en orden. Es también la lista de lo que cada
// rol puede abrir: App solo crea rutas para estas secciones, así que una dirección de otro rol
// lleva al inicio. Quien decide de verdad los permisos sigue siendo el servidor.
export interface Seccion {
  ruta: string;
  etiqueta: string;
  icono: NombreIcono;
}

export const SECCIONES: Record<Rol, Seccion[]> = {
  administrador: [
    { ruta: '/equipos', etiqueta: 'Equipos', icono: 'equipos' },
    { ruta: '/prestamos', etiqueta: 'Préstamos', icono: 'prestamos' },
  ],
  encargado: [
    { ruta: '/prestamos', etiqueta: 'Préstamos', icono: 'prestamos' },
    { ruta: '/inventario', etiqueta: 'Inventario', icono: 'equipos' },
  ],
  usuario: [],
};

// Dónde empieza cada rol al entrar (o al abrir "/").
export function inicioDe(rol: Rol): string {
  switch (rol) {
    case 'administrador':
      return '/equipos';
    case 'encargado':
      return '/inventario';
    case 'usuario':
      return '/';
  }
}
