import { Route, Routes } from 'react-router';
import Prestamos from './Prestamos.tsx';

// Rutas de la sección de préstamos, relativas a /prestamos. El formulario y el detalle se
// agregan en las siguientes tareas.
export default function SeccionPrestamos() {
  return (
    <Routes>
      <Route index element={<Prestamos />} />
    </Routes>
  );
}
