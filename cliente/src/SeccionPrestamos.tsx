import { Route, Routes } from 'react-router';
import Prestamos from './Prestamos.tsx';
import RegistrarPrestamo from './RegistrarPrestamo.tsx';
import type { UsuarioSesion } from './useSesion.ts';

// Rutas de la sección de préstamos, relativas a /prestamos. El detalle se agrega en la
// siguiente tarea.
export default function SeccionPrestamos({ usuario }: { usuario: UsuarioSesion }) {
  return (
    <Routes>
      <Route index element={<Prestamos />} />
      <Route path="nuevo" element={<RegistrarPrestamo usuario={usuario} />} />
    </Routes>
  );
}
