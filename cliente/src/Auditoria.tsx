import { useState } from 'react';
import { ACCIONES, detalleDe, fechaHora, textoAccion } from './auditoria.ts';
import type { FiltroAccion } from './auditoria.ts';
import { ErrorConReintento, Titulo } from './components/Controles.tsx';
import Paginacion from './components/Paginacion.tsx';
import Pastilla from './components/Pastilla.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import { useAuditoria } from './useAuditoria.ts';

// El rastro de los cambios sensibles, solo para el administrador: qué pasó, sobre qué, por qué,
// quién y cuándo, del más reciente al más antiguo. Solo se lee; las filas las escriben las propias
// acciones. El filtro y la página viven aquí (no en la dirección): es una consulta de revisión,
// no algo a lo que se vuelva.
export default function Auditoria() {
  const [accion, setAccion] = useState<FiltroAccion>('todas');
  const [pagina, setPagina] = useState(1);
  const { carga, recargar, actualizando } = useAuditoria({ accion, pagina });
  const datos = carga.estado === 'listo' ? carga.datos : null;

  function elegir(nueva: FiltroAccion) {
    setAccion(nueva);
    setPagina(1);
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <Titulo>Auditoría</Titulo>
        <p className="m-0 max-w-[62ch] text-rl-suave">
          Lo que se eliminó, se dio de baja o se corrigió, y quién lo hizo. Solo se puede consultar.
        </p>
      </header>

      {/* El filtro se queda aunque la lista falle: si no, un error que se repite no tendría salida. */}
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Filtrar por acción">
        <Pastilla activa={accion === 'todas'} alPulsar={() => elegir('todas')}>
          Todas
        </Pastilla>
        {ACCIONES.map((nombre) => (
          <Pastilla key={nombre} activa={accion === nombre} alPulsar={() => elegir(nombre)}>
            {textoAccion(nombre)}
          </Pastilla>
        ))}
      </div>

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando la auditoría…</p>}

      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {datos && (
        <>
          {/* Mientras llega la vista nueva se ve la anterior, atenuada. */}
          <div aria-busy={actualizando} className={actualizando ? 'opacity-60' : undefined}>
            {datos.registros.length === 0 ? (
              <p className="m-0 rounded-[10px] border border-rl-linea bg-white px-5 py-6 text-rl-suave">
                {accion === 'todas'
                  ? 'Todavía no hay nada en la auditoría.'
                  : 'No hay registros de esta acción.'}
              </p>
            ) : (
              <Tabla
                columnas={['Cuándo', 'Quién', 'Qué', 'Sobre', 'Motivo']}
                densidad="amplia"
                anchoMinimo="min-w-[820px]"
              >
                {datos.registros.map((registro) => (
                  <tr key={registro.id} className="border-b border-rl-linea last:border-b-0">
                    <Celda className="text-sm whitespace-nowrap">
                      {fechaHora(registro.creadoEn)}
                    </Celda>
                    <Celda className="text-sm">{registro.usuario.nombre}</Celda>
                    <Celda>
                      <strong>{textoAccion(registro.accion)}</strong>
                    </Celda>
                    <Celda className="text-sm">{detalleDe(registro)}</Celda>
                    <Celda className="text-sm">{registro.motivo ?? '—'}</Celda>
                  </tr>
                ))}
              </Tabla>
            )}
          </div>

          <Paginacion
            pagina={datos.pagina}
            paginas={datos.paginas}
            ocupada={actualizando}
            alIr={setPagina}
          />
        </>
      )}
    </>
  );
}
