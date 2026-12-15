import { Navigate, Route, Routes } from 'react-router';
import Equipos from './Equipos.tsx';
import FichaEquipo from './FichaEquipo.tsx';

// Rutas de la sección Equipos del administrador, relativas a /equipos: la gestión y la ficha de
// un equipo.
export default function SeccionEquipos() {
  return (
    <Routes>
      <Route index element={<Equipos />} />
      <Route path=":id" element={<FichaEquipo volverA="/equipos" etiquetaVolver="Equipos" />} />
      <Route path="*" element={<Navigate to="/equipos" replace />} />
    </Routes>
  );
}
