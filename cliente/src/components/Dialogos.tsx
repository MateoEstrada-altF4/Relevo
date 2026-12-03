import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alerta, AreaTexto, Boton } from './Controles.tsx';
import { nombreDe } from '../formato.ts';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';
import { LARGO_MAX_MOTIVO } from '../useEquipos.ts';
import type { Equipo } from '../useEquipos.ts';

// Los diálogos comparten la forma de enviar: se muestra el error si el servidor rechaza
// la acción, y la ventana se cierra desde fuera cuando sale bien.
export function useEnvio(accion: () => Promise<string | null>) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const resultado = await accion();
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return { error, enviando, enviar };
}

function textoDeHistorial(equipo: Equipo): string {
  if (equipo.prestamos > 0) {
    const palabra = equipo.prestamos === 1 ? 'préstamo' : 'préstamos';
    return `Este equipo tiene ${equipo.prestamos} ${palabra} en su historial, por eso no se elimina.`;
  }
  return 'Este equipo tiene historial, por eso no se elimina.';
}

// Dar de baja un equipo: sale del inventario conservando sus registros. El motivo es
// obligatorio porque queda en la auditoría.
export function DialogoBaja({
  equipo,
  alEnviar,
  alCerrar,
}: {
  equipo: Equipo;
  alEnviar: (motivo: string) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const { error, enviando, enviar } = useEnvio(() => alEnviar(motivo.trim()));

  return (
    <Modal titulo={`Dar de baja ${nombreDe(equipo)}`} alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4">
        <p className="m-0">
          {equipo.tieneHistorial ? `${textoDeHistorial(equipo)} ` : ''}
          Dejará de estar disponible y sus registros se conservan.
        </p>
        <AreaTexto
          etiqueta="Motivo"
          valor={motivo}
          alCambiar={setMotivo}
          placeholder="Ejemplo: pantalla dañada, fuera de garantía"
          ayuda="Obligatorio. Queda en la auditoría."
          maxLength={LARGO_MAX_MOTIVO}
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante="peligro" type="submit" disabled={enviando}>
            {enviando ? 'Guardando…' : 'Dar de baja'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

// Eliminar un equipo que nunca tuvo historial. No se puede deshacer, pero queda constancia.
export function DialogoEliminar({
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
    <Modal titulo={`Eliminar ${nombreDe(equipo)}`} alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4">
        <p className="m-0">
          Nunca se ha prestado, así que se puede eliminar del inventario. Esta acción no se puede
          deshacer.
        </p>
        <p className="m-0 flex items-center gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal">
          <Icono nombre="escudo" tamano={18} />
          Quedará una constancia en la auditoría con tu usuario.
        </p>
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Conservar equipo
          </Boton>
          <Boton variante="peligro" type="submit" disabled={enviando}>
            <Icono nombre="papelera" tamano={17} />
            {enviando ? 'Eliminando…' : 'Eliminar equipo'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
