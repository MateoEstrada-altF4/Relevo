import { Navigate, Route, Routes } from 'react-router';
import MiPrestamo from './MiPrestamo.tsx';
import MisPrestamos from './MisPrestamos.tsx';
import type { UsuarioSesion } from './useSesion.ts';

// Rutas de la sección del usuario, relativas a /mis-prestamos: la lista y un préstamo.
export default function SeccionMisPrestamos({ usuario }: { usuario: UsuarioSesion }) {
  return (
    <Routes>
      <Route index element={<MisPrestamos />} />
      <Route path=":id" element={<MiPrestamo usuario={usuario} />} />
      {/* Cualquier otra dirección dentro de la sección vuelve a la lista. */}
      <Route path="*" element={<Navigate to="/mis-prestamos" replace />} />
    </Routes>
  );
}
