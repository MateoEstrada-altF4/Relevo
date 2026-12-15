import { useMisAvisosCompartidos } from './AvisosContexto.tsx';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import EnlaceBoton from './components/EnlaceBoton.tsx';
import { nombreDe } from './formato.ts';
import { textoMiAviso, urlMiPrestamo } from './misPrestamos.ts';

// Mis avisos (boceto 44): los préstamos propios que ya pasaron su fecha. Son los mismos datos que
// el número de la barra lateral (los pide una sola vez el ProveedorMisAvisos), así el contador y
// la lista no se contradicen. La respuesta a una solicitud no es un aviso de aquí (el servidor
// solo entrega los de préstamos vencidos): se lee en «Mis solicitudes».
export default function MisAvisos() {
  const { carga, recargar } = useMisAvisosCompartidos();

  return (
    <>
      <Titulo>Avisos</Titulo>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando tus avisos…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' &&
        (carga.datos.avisos.length === 0 ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            No tienes avisos abiertos.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {carga.datos.avisos.map((aviso) => {
              const { titulo, detalle } = textoMiAviso(aviso);
              return (
                <li
                  key={aviso.id}
                  aria-label={nombreDe(aviso.equipo)}
                  className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[10px] border border-rl-linea bg-white px-5 py-4"
                >
                  {/* El aviso no se dice solo con color: lleva ▲ y texto. */}
                  <span
                    aria-hidden="true"
                    className="flex size-[46px] flex-none items-center justify-center rounded-full bg-rl-aviso text-lg"
                  >
                    ▲
                  </span>
                  <div className="min-w-0 flex-[1_1_240px]">
                    <strong className="block">{titulo}</strong>
                    <span className="text-sm text-rl-suave">{detalle}</span>
                  </div>
                  <EnlaceBoton
                    a={urlMiPrestamo(aviso.prestamoId)}
                    variante="secundario"
                    etiqueta={`Ver préstamo de ${nombreDe(aviso.equipo)}`}
                  >
                    Ver préstamo
                  </EnlaceBoton>
                </li>
              );
            })}
          </ul>
        ))}
    </>
  );
}
