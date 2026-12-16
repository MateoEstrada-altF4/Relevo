import { Navigate } from 'react-router';
import EnlaceBoton from './components/EnlaceBoton.tsx';
import { Titulo } from './components/Controles.tsx';
import { MarcaRelevo } from './components/Iconos.tsx';
import { URL_MIS_SOLICITUDES } from './enlacesSolicitudes.ts';
import { esMarcaEnviada, fraseDeEnviada } from './solicitudes.ts';
import { useMarcaDeNavegacion } from './useMarcaDeNavegacion.ts';

// Solicitud enviada (boceto 39): la confirmación de lo que se acaba de pedir (un equipo o más
// tiempo). Llega con la marca «enviada» en el estado de navegación y se ve una sola vez: al
// recargar o volver atrás la marca ya no está, y no hay qué confirmar, así que se vuelve a la lista.
export default function SolicitudEnviada() {
  const [marca] = useMarcaDeNavegacion('enviada', esMarcaEnviada);
  if (marca === null) return <Navigate to={URL_MIS_SOLICITUDES} replace />;

  return (
    <section className="flex flex-col items-start gap-4 pt-[clamp(24px,10vh,120px)]">
      <MarcaRelevo tamano={64} />
      <div role="status" className="flex max-w-[640px] flex-col gap-3">
        <Titulo>Solicitud enviada</Titulo>
        <p className="m-0 text-[17px]">{fraseDeEnviada(marca)}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <EnlaceBoton a={URL_MIS_SOLICITUDES}>Ver mis solicitudes</EnlaceBoton>
        <EnlaceBoton a="/mis-equipos" variante="secundario">
          Volver a mis equipos
        </EnlaceBoton>
      </div>
    </section>
  );
}
