import { useState } from 'react';
import { fechaCorta, nombreDe } from '../formato.ts';
import { hoyLocal } from '../prestamos.ts';
import { LARGO_MAX_DESCRIPCION } from '../useEquipos.ts';
import type { DatosMantenimiento, Equipo } from '../useEquipos.ts';
import { useMantenimientos } from '../useMantenimientos.ts';
import { Alerta, AreaTexto, Boton, Campo, ErrorConReintento } from './Controles.tsx';
import { useEnvio } from './Dialogos.tsx';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';

// Mandar un equipo disponible a mantenimiento: desde ese momento no se puede prestar. No pide
// datos; solo confirma, porque cambia lo que el resto de la gente puede hacer con el equipo.
export function DialogoEnviarMantenimiento({
  equipo,
  alConfirmar,
  alCerrar,
}: {
  equipo: Equipo;
  alConfirmar: () => Promise<string | null>;
  alCerrar: () => void;
}) {
  const { error, enviando, enviar } = useEnvio(alConfirmar);

  return (
    <Modal titulo={`Enviar ${nombreDe(equipo)} a mantenimiento`} alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4">
        <p className="m-0">
          Mientras esté en mantenimiento no se podrá prestar. Cuando vuelva, registra el
          mantenimiento y quedará disponible otra vez.
        </p>
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            {enviando ? 'Enviando…' : 'Enviar a mantenimiento'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

// El historial de mantenimientos de un equipo, del más reciente al más antiguo. Es solo lectura:
// se pide al servidor al abrir la ventana, así que muestra siempre lo último que hay. Sirve para
// cualquier equipo, también uno de baja o prestado: el historial no depende del estado.
export function DialogoHistorialMantenimiento({
  equipo,
  alCerrar,
}: {
  equipo: Equipo;
  alCerrar: () => void;
}) {
  const { carga, recargar } = useMantenimientos(equipo.id);

  return (
    <Modal titulo={`Mantenimientos de ${nombreDe(equipo)}`} alCerrar={alCerrar}>
      <div className="flex flex-col gap-4">
        {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando el historial…</p>}
        {carga.estado === 'error' && (
          <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
        )}
        {carga.estado === 'listo' && carga.datos.length === 0 && (
          <p className="m-0 text-rl-suave">Este equipo todavía no tiene mantenimientos.</p>
        )}
        {carga.estado === 'listo' && carga.datos.length > 0 && (
          <ul className="m-0 flex max-h-[min(420px,60vh)] list-none flex-col gap-3 overflow-y-auto p-0">
            {carga.datos.map((servicio) => (
              <li
                key={servicio.id}
                className="rounded-lg border border-rl-linea px-3.5 py-3 text-sm"
              >
                <p className="m-0 font-bold">{fechaCorta(servicio.fecha)}</p>
                <p className="m-0 mt-1 break-words whitespace-pre-line">{servicio.descripcion}</p>
                <p className="m-0 mt-1.5 text-[13px] text-rl-suave">
                  Lo anotó {servicio.registradoPor}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Boton variante="texto" onClick={alCerrar}>
            Cerrar
          </Boton>
        </div>
      </div>
    </Modal>
  );
}

// Anotar un mantenimiento ya hecho: el día (hoy por defecto, no futuro) y qué se le hizo al
// equipo. El servidor mueve el último mantenimiento, calcula el próximo con la frecuencia del
// equipo y lo deja disponible; el texto de abajo dice qué va a pasar con ese equipo en concreto.
export function DialogoRegistrarMantenimiento({
  equipo,
  alEnviar,
  alCerrar,
}: {
  equipo: Equipo;
  alEnviar: (datos: DatosMantenimiento) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const hoy = hoyLocal();
  const [fecha, setFecha] = useState(hoy);
  const [descripcion, setDescripcion] = useState('');
  const { error, enviando, enviar } = useEnvio(() =>
    alEnviar({ fecha, descripcion: descripcion.trim() }),
  );
  const frecuencia = equipo.frecuenciaMantenimientoMeses;

  return (
    <Modal titulo={`Registrar mantenimiento de ${nombreDe(equipo)}`} alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4">
        <Campo
          etiqueta="Fecha del mantenimiento"
          tipo="date"
          valor={fecha}
          alCambiar={setFecha}
          requerido
          max={hoy}
          ayuda="El día en que se hizo (hoy o antes)."
        />
        <AreaTexto
          etiqueta="Qué se le hizo"
          valor={descripcion}
          alCambiar={setDescripcion}
          placeholder="Ejemplo: limpieza interna y cambio de pasta térmica"
          ayuda="Obligatorio."
          maxLength={LARGO_MAX_DESCRIPCION}
        />
        <p className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal">
          <Icono nombre="check" tamano={18} />
          <span>
            {frecuencia
              ? `El próximo mantenimiento se calcula con su frecuencia: cada ${frecuencia} ${frecuencia === 1 ? 'mes' : 'meses'}.`
              : 'Este equipo no tiene frecuencia de mantenimiento, así que el próximo no se calcula.'}
            {equipo.estado === 'en_mantenimiento' ? ' Quedará disponible.' : ''}
          </span>
        </p>
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            <Icono nombre="check" tamano={17} />
            {enviando ? 'Registrando…' : 'Registrar mantenimiento'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
