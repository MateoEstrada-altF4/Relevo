import { Navigate, Route, Routes } from 'react-router';
import FichaEquipo from './FichaEquipo.tsx';
import Inventario from './Inventario.tsx';

// Rutas de la sección Inventario del encargado, relativas a /inventario: las tarjetas y la ficha
// de un equipo.
export default function SeccionInventario() {
  return (
    <Routes>
      <Route index element={<Inventario />} />
      <Route
        path=":id"
        element={<FichaEquipo volverA="/inventario" etiquetaVolver="Inventario" />}
      />
      <Route path="*" element={<Navigate to="/inventario" replace />} />
    </Routes>
  );
}
