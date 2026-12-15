import { Navigate, Route, Routes } from 'react-router';
import Disponibles from './Disponibles.tsx';
import SolicitarEquipo from './SolicitarEquipo.tsx';

// Rutas de la sección «Disponibles», relativas a /disponibles: la lista y pedir un equipo.
export default function SeccionDisponibles() {
  return (
    <Routes>
      <Route index element={<Disponibles />} />
      <Route path="solicitar" element={<SolicitarEquipo />} />
      {/* Cualquier otra dirección dentro de la sección vuelve a la lista. */}
      <Route path="*" element={<Navigate to="/disponibles" replace />} />
    </Routes>
  );
}
