import { Navigate, Route, Routes } from 'react-router';
import MiPrestamo from './MiPrestamo.tsx';
import MisPrestamos from './MisPrestamos.tsx';
import type { UsuarioSesion } from './useSesion.ts';

// Rutas de la sección del usuario, relativas a /mis-prestamos: la lista, un préstamo y la ventana
// de pedir más tiempo sobre él.
export default function SeccionMisPrestamos({ usuario }: { usuario: UsuarioSesion }) {
  return (
    <Routes>
      <Route index element={<MisPrestamos />} />
      <Route path=":id" element={<MiPrestamo usuario={usuario} />} />
      <Route path=":id/mas-tiempo" element={<MiPrestamo usuario={usuario} masTiempo />} />
      {/* Cualquier otra dirección dentro de la sección vuelve a la lista. */}
      <Route path="*" element={<Navigate to="/mis-prestamos" replace />} />
    </Routes>
  );
}
