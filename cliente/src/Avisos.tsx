import { useState } from 'react';
import { Link } from 'react-router';
import { pedir } from './api.ts';
import { useAvisosCompartidos } from './AvisosContexto.tsx';
import {
  franjaDeFalla,
  textoRetraso,
  textoRevisionHecha,
  textoUltimaRevision,
  urlDeAviso,
} from './avisos.ts';
import type { Aviso } from './avisos.ts';
import { Alerta, Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import { Icono } from './components/Iconos.tsx';
import { nombreDe } from './formato.ts';
import type { UsuarioSesion } from './useSesion.ts';

const TEXTO_TIPO: Record<Aviso['tipo'], string> = {
  prestamo_vencido: 'Préstamo vencido',
  mantenimiento_pendiente: 'Mantenimiento pendiente',
};

// Hacia dónde lleva el enlace de cada fila, dicho con palabras.
function textoEnlace(aviso: Aviso, rol: UsuarioSesion['rol']): string {
  if (aviso.tipo === 'prestamo_vencido') return 'Ver préstamo';
  return rol === 'administrador' ? 'Ir a Equipos' : 'Ir a Inventario';
}

// Lo que dejó la revisión diaria: préstamos que se pasaron de fecha y equipos a los que ya les toca
// mantenimiento. Solo se muestran los que siguen sin atender. El administrador puede ejecutar la
// revisión a mano ("Revisar ahora"), por ejemplo para ensayar sin esperar a la hora de cada día.
export default function Avisos({ usuario }: { usuario: UsuarioSesion }) {
  const { carga, recargar } = useAvisosCompartidos();
  const [revisando, setRevisando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const [errorRevision, setErrorRevision] = useState<string | null>(null);

  async function revisarAhora() {
    setRevisando(true);
    setResultado(null);
    setErrorRevision(null);
    const respuesta = await pedir<{ ejecucion: { avisosCreados: number } }>(
      '/api/avisos/revision',
      {
        metodo: 'POST',
      },
    );
    if (respuesta.ok) {
      setResultado(textoRevisionHecha(respuesta.datos.ejecucion.avisosCreados));
      await recargar();
    } else {
      setErrorRevision(respuesta.error);
      // Una revisión que falla queda anotada como la última corrida (fallida): se vuelve a pedir la
      // lista para que la franja y la línea de «Última revisión» lo digan, en vez de seguir
      // mostrando la corrida anterior como si todo estuviera bien.
      await recargar();
    }
    setRevisando(false);
  }

  const lista = carga.estado === 'listo' ? carga.datos : null;
  const franja = franjaDeFalla(usuario.rol, lista?.ultimaRevision ?? null);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <div className="flex flex-col gap-1">
          <Titulo>Avisos</Titulo>
          <p className="m-0 max-w-[62ch] text-rl-suave">
            Préstamos que se pasaron de fecha y equipos a los que ya les toca mantenimiento.
          </p>
        </div>
        {usuario.rol === 'administrador' && (
          <Boton onClick={() => void revisarAhora()} disabled={revisando}>
            <Icono nombre="reloj" tamano={17} />
            {revisando ? 'Revisando…' : 'Revisar ahora'}
          </Boton>
        )}
      </header>

      {resultado !== null && (
        <p
          role="status"
          className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal"
        >
          <Icono nombre="check" tamano={17} />
          {resultado}
        </p>
      )}
      <Alerta mensaje={errorRevision} />

      {/* Si la última revisión falló, la lista puede estar incompleta: se dice ARRIBA de todo. */}
      {franja &&
        (franja.nivel === 'error' ? (
          <Alerta mensaje={franja.texto} />
        ) : (
          <p
            role="status"
            className="m-0 rounded-lg border border-rl-aviso bg-rl-aviso/40 px-3.5 py-3 text-sm text-rl-tinta"
          >
            {franja.texto}
          </p>
        ))}

      {lista && (
        <p className="m-0 text-sm text-rl-suave">
          {textoUltimaRevision(lista.ultimaRevision, lista.zonaHoraria)}
        </p>
      )}

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando los avisos…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {lista &&
        (lista.avisos.length === 0 ? (
          <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
            No hay avisos abiertos.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {lista.avisos.map((aviso) => (
              <li
                key={aviso.id}
                aria-label={nombreDe(aviso.equipo)}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border border-rl-linea bg-white px-5 py-4"
              >
                {/* Como en los préstamos, el aviso no se dice solo con color: lleva ▲ y texto. */}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rl-aviso px-2.5 py-1 text-[12.5px] leading-tight font-semibold whitespace-nowrap text-rl-tinta">
                  <span aria-hidden="true" className="text-[10px]">
                    ▲
                  </span>
                  {TEXTO_TIPO[aviso.tipo]}
                </span>
                <div className="min-w-0 flex-[1_1_200px]">
                  <strong>{nombreDe(aviso.equipo)}</strong>
                  {aviso.prestamo && <span> · {aviso.prestamo.persona}</span>}
                  <div className="text-sm text-rl-suave">{textoRetraso(aviso)}</div>
                </div>
                <Link
                  to={urlDeAviso(aviso, usuario.rol)}
                  aria-label={`${textoEnlace(aviso, usuario.rol)} de ${nombreDe(aviso.equipo)}`}
                  className="text-sm font-semibold whitespace-nowrap text-acento hover:underline"
                >
                  {textoEnlace(aviso, usuario.rol)}
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
