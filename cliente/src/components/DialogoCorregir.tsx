import { useState } from 'react';
import type { FormEvent } from 'react';
import { nombreDe } from '../formato.ts';
import { comprobante, sumarDias } from '../prestamos.ts';
import type { Prestamo } from '../prestamos.ts';
import { Alerta, AreaTexto, Boton, Campo } from './Controles.tsx';
import Modal from './Modal.tsx';

const LARGO_MAX_TEXTO = 500;

export interface CorreccionPrestamo {
  fechaPrevista: string;
  nota: string | null;
  motivo: string | null;
}

// Corregir un préstamo abierto: la fecha prevista y la nota. Si la fecha cambia, el servidor lo
// anota en la auditoría con el motivo (opcional). `alEnviar` devuelve null si salió bien, o el
// mensaje de error; la ventana se cierra desde fuera cuando sale bien.
export default function DialogoCorregir({
  prestamo,
  alEnviar,
  alCerrar,
}: {
  prestamo: Prestamo;
  alEnviar: (cambios: CorreccionPrestamo) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [fechaPrevista, setFechaPrevista] = useState(prestamo.fechaPrevista);
  const [nota, setNota] = useState(prestamo.nota ?? '');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar({
      fechaPrevista,
      nota: nota.trim() === '' ? null : nota.trim(),
      motivo: motivo.trim() === '' ? null : motivo.trim(),
    });
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo={`Corregir ${comprobante(prestamo.id)} · ${nombreDe(prestamo.equipo)}`}
      alCerrar={alCerrar}
    >
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
        <Campo
          etiqueta="Fecha prevista de devolución"
          tipo="date"
          valor={fechaPrevista}
          alCambiar={setFechaPrevista}
          requerido
          min={sumarDias(prestamo.fechaSalida, 1)}
          ayuda="Debe ser posterior a la salida."
        />
        <AreaTexto
          etiqueta="Nota (opcional)"
          valor={nota}
          alCambiar={setNota}
          placeholder="Para qué se presta, accesorios incluidos"
          maxLength={LARGO_MAX_TEXTO}
          requerido={false}
        />
        <AreaTexto
          etiqueta="Motivo (opcional)"
          valor={motivo}
          alCambiar={setMotivo}
          placeholder="Ejemplo: lo pidió el profesor"
          ayuda="Si cambias la fecha, queda en la auditoría junto con el cambio."
          maxLength={LARGO_MAX_TEXTO}
          requerido={false}
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            {enviando ? 'Guardando…' : 'Guardar corrección'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
