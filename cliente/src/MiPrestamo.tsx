import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { pedir } from './api.ts';
import Comprobante from './components/Comprobante.tsx';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import EnlaceBoton from './components/EnlaceBoton.tsx';
import EnlaceVolver from './components/EnlaceVolver.tsx';
import { Icono } from './components/Iconos.tsx';
import PildoraPrestamo from './components/PildoraPrestamo.tsx';
import DialogoMasTiempo from './DialogoMasTiempo.tsx';
import { SOLICITUDES_LISTAS, urlMasTiempo, URL_SOLICITUD_ENVIADA } from './enlacesSolicitudes.ts';
import { fechaLarga, nombreDe } from './formato.ts';
import {
  busquedaDeMisPrestamos,
  buscarMiPrestamo,
  esAbierto,
  estadoDeMiPrestamo,
  urlMiPrestamo,
} from './misPrestamos.ts';
import type { MiPrestamo } from './misPrestamos.ts';
import { hoyLocal } from './prestamos.ts';
import { codigoDeError, cuerpoMasTiempo, marcaDeEnviada } from './solicitudes.ts';
import type { Solicitud } from './solicitudes.ts';
import { useMisPrestamos } from './useMisPrestamos.ts';
import type { UsuarioSesion } from './useSesion.ts';

// Un préstamo propio (boceto 42): el comprobante y cómo devolverlo. La ruta /mis-prestamos/:id
// reutiliza el componente al pasar de un préstamo a otro; con key={id} React monta uno nuevo y una
// respuesta tardía del anterior no pinta el equivocado.
// Con `masTiempo` (la ruta /mis-prestamos/:id/mas-tiempo) se abre además la ventana de pedir más
// tiempo (boceto 43), de modo que la dirección de la ventana se puede abrir, recargar y volver atrás.
export default function MiPrestamo({
  usuario,
  masTiempo = false,
}: {
  usuario: UsuarioSesion;
  masTiempo?: boolean;
}) {
  const { id = '' } = useParams();
  return <Detalle key={id} id={id} usuario={usuario} masTiempo={masTiempo} />;
}

function Detalle({
  id,
  usuario,
  masTiempo,
}: {
  id: string;
  usuario: UsuarioSesion;
  masTiempo: boolean;
}) {
  const { carga, recargar } = useMisPrestamos();
  const ubicacion = useLocation();
  const navegar = useNavigate();
  const volverA = `/mis-prestamos${busquedaDeMisPrestamos(ubicacion.state)}`;
  const prestamo = carga.estado === 'listo' ? buscarMiPrestamo(carga.datos.prestamos, id) : null;
  // Solo se puede pedir más tiempo sobre un préstamo propio, abierto y sin otra petición esperando
  // (la regla del servidor, que es quien decide; aquí solo se evita abrir una ventana inútil).
  const puedePedir = prestamo !== null && esAbierto(prestamo) && !prestamo.conSolicitudPendiente;
  // Si el servidor contestó que algo cambió (409), al cerrar la ventana se vuelve a leer el préstamo
  // para que el botón y los textos dejen de ofrecer lo que ya no se puede.
  const [hayConflicto, setHayConflicto] = useState(false);
  const direccion = urlMiPrestamo(prestamo?.id ?? 0);

  async function pedirMasTiempo(
    prestamoActual: MiPrestamo,
    datos: { fechaHasta: string; motivo: string },
  ): Promise<string | null> {
    const respuesta = await pedir<{ solicitud: Solicitud }>('/api/solicitudes', {
      metodo: 'POST',
      cuerpo: cuerpoMasTiempo(prestamoActual.id, datos),
    });
    if (respuesta.ok) {
      void navegar(URL_SOLICITUD_ENVIADA, {
        state: { enviada: marcaDeEnviada(respuesta.datos.solicitud) },
      });
      return null;
    }
    if (respuesta.estado === 409 || codigoDeError(respuesta.cuerpo) === 'PRESTAMO_NO_EXISTE') {
      setHayConflicto(true);
    }
    return respuesta.error;
  }

  function cerrarVentana() {
    void navegar(direccion, { replace: true, state: ubicacion.state });
    if (hayConflicto) void recargar();
  }

  return (
    <>
      <EnlaceVolver a={volverA} texto="Mis préstamos" />

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando el préstamo…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}
      {carga.estado === 'listo' &&
        (prestamo === null ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6">
            No encontramos ese préstamo entre los tuyos.{' '}
            <Link to="/mis-prestamos" className="font-semibold text-acento hover:underline">
              Ver mis préstamos
            </Link>
          </p>
        ) : (
          <>
            <Contenido prestamo={prestamo} usuario={usuario} />
            {masTiempo &&
              (puedePedir ? (
                <DialogoMasTiempo
                  prestamo={prestamo}
                  alEnviar={(datos) => pedirMasTiempo(prestamo, datos)}
                  alCerrar={cerrarVentana}
                />
              ) : (
                // Ya devuelto, o ya con una petición esperando: la dirección no tiene qué abrir y se
                // vuelve al préstamo, que explica por qué.
                <Navigate to={direccion} replace state={ubicacion.state} />
              ))}
          </>
        ))}
    </>
  );
}

function Contenido({ prestamo, usuario }: { prestamo: MiPrestamo; usuario: UsuarioSesion }) {
  const estado = estadoDeMiPrestamo(prestamo, hoyLocal());
  const devuelto = prestamo.fechaDevolucion !== null;
  const vencido = estado.tipo === 'tarde';
  const nombre = nombreDe(prestamo.equipo);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Titulo>{nombre}</Titulo>
        <PildoraPrestamo estado={estado} />
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] items-start gap-5">
        <Comprobante
          id={prestamo.id}
          equipo={nombre}
          persona={usuario.nombre}
          // El nombre de quien registró el préstamo es un dato interno que el servidor no entrega
          // al usuario: se nombra por su función.
          entrega="El encargado"
          fechaSalida={prestamo.fechaSalida}
          fechaPrevista={prestamo.fechaPrevista}
        />

        <div className="flex flex-col gap-4">
          <section
            aria-labelledby="como-devolverlo"
            className="flex flex-col items-start gap-3 rounded-[14px] border border-rl-linea bg-white p-6"
          >
            <h2
              id="como-devolverlo"
              className="m-0 font-display text-[22px] font-extrabold [font-stretch:112%]"
            >
              {devuelto ? 'Ya lo devolviste' : 'Cómo devolverlo'}
            </h2>
            <p className="m-0">
              {devuelto
                ? `Lo devolviste el ${fechaLarga(prestamo.fechaDevolucion ?? '', false)}.`
                : vencido
                  ? `Debías devolverlo el ${fechaLarga(prestamo.fechaPrevista)}. Llévalo al encargado lo antes posible: él registrará la devolución.`
                  : `Entrégalo al encargado a más tardar el ${fechaLarga(prestamo.fechaPrevista)}. Él registrará la devolución.`}
            </p>
            {!devuelto && prestamo.conSolicitudPendiente && (
              <p className="m-0 text-rl-suave">Ya pediste más tiempo: espera la respuesta.</p>
            )}
            {/* Enganche del PR de solicitudes (#47): pedir más tiempo. */}
            {SOLICITUDES_LISTAS && !devuelto && !prestamo.conSolicitudPendiente && (
              <EnlaceBoton a={urlMasTiempo(prestamo.id)} variante="secundario">
                Pedir más tiempo
              </EnlaceBoton>
            )}
          </section>

          {!devuelto && (
            <p className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal">
              <Icono nombre="reloj" tamano={17} />
              Tú no registras la devolución. Solo el encargado puede hacerlo.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
