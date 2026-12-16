import { Navigate, Route, Routes } from 'react-router';
import MisSolicitudes from './MisSolicitudes.tsx';
import SolicitudEnviada from './SolicitudEnviada.tsx';

// Rutas de la sección del usuario, relativas a /mis-solicitudes: la lista y la confirmación de
// «Solicitud enviada».
export default function SeccionMisSolicitudes() {
  return (
    <Routes>
      <Route index element={<MisSolicitudes />} />
      <Route path="enviada" element={<SolicitudEnviada />} />
      {/* Cualquier otra dirección dentro de la sección vuelve a la lista. */}
      <Route path="*" element={<Navigate to="/mis-solicitudes" replace />} />
    </Routes>
  );
}
