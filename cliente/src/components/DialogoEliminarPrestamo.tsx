import { useState } from 'react';
import type { FormEvent } from 'react';
import { nombreDe } from '../formato.ts';
import { comprobante, LARGO_MAX_NOTA } from '../prestamos.ts';
import type { Prestamo } from '../prestamos.ts';
import { Alerta, AreaTexto, Boton } from './Controles.tsx';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';

// Eliminar un préstamo abierto que se registró por error (boceto "Eliminar préstamo con
// motivo"). El motivo es obligatorio porque queda en la auditoría. `alEnviar` devuelve null si
// salió bien, o el mensaje de error (por ejemplo, si el préstamo ya se devolvió); la pantalla
// que lo abre se encarga de salir de aquí cuando sale bien.
export default function DialogoEliminarPrestamo({
  prestamo,
  alEnviar,
  alCerrar,
}: {
  prestamo: Prestamo;
  alEnviar: (motivo: string) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar(motivo.trim());
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Eliminar este préstamo" alCerrar={alCerrar}>
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
        <p className="m-0 font-semibold">
          {comprobante(prestamo.id)} · {nombreDe(prestamo.equipo)} · {prestamo.persona}
        </p>
        <p className="m-0">
          Elimina un préstamo solo si se registró por error. Los préstamos con devolución no se
          pueden eliminar.
        </p>
        <AreaTexto
          etiqueta="Motivo"
          valor={motivo}
          alCambiar={setMotivo}
          placeholder="Ejemplo: escogí el equipo equivocado"
          ayuda="Obligatorio. Queda en la auditoría con tu usuario y los datos mínimos del préstamo."
          maxLength={LARGO_MAX_NOTA}
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Conservar préstamo
          </Boton>
          <Boton variante="peligro" type="submit" disabled={enviando}>
            <Icono nombre="papelera" tamano={17} />
            {enviando ? 'Eliminando…' : 'Eliminar préstamo'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
