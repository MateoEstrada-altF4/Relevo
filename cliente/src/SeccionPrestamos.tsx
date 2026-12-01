import { Navigate, Route, Routes } from 'react-router';
import DetallePrestamo from './DetallePrestamo.tsx';
import Prestamos from './Prestamos.tsx';
import RegistrarPrestamo from './RegistrarPrestamo.tsx';
import type { UsuarioSesion } from './useSesion.ts';

// Rutas de la sección de préstamos, relativas a /prestamos: la lista, el formulario y el
// detalle. "nuevo" va antes que ":id" solo por claridad: React Router elige la ruta más
// específica, así que "nuevo" nunca se toma por un id.
export default function SeccionPrestamos({ usuario }: { usuario: UsuarioSesion }) {
  return (
    <Routes>
      <Route index element={<Prestamos />} />
      <Route path="nuevo" element={<RegistrarPrestamo usuario={usuario} />} />
      <Route path=":id" element={<DetallePrestamo />} />
      {/* Cualquier otra dirección dentro de la sección vuelve a la lista. */}
      <Route path="*" element={<Navigate to="/prestamos" replace />} />
    </Routes>
  );
}
