import { useState } from 'react';
import type { FormEvent } from 'react';
import { nombreDe } from '../formato.ts';
import { comprobante, hoyLocal, LARGO_MAX_NOTA } from '../prestamos.ts';
import type { DevolucionPrestamo, Prestamo } from '../prestamos.ts';
import { Alerta, AreaTexto, Boton, Campo } from './Controles.tsx';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';

// Registrar la devolución de un préstamo abierto: la fecha (hoy por defecto, desde la salida hasta
// hoy) y, si hace falta, cómo volvió el equipo. `alEnviar` devuelve null si salió bien, o el
// mensaje de error; la pantalla que lo abre se encarga de salir de aquí cuando sale bien.
export default function DialogoDevolver({
  prestamo,
  alEnviar,
  alCerrar,
}: {
  prestamo: Prestamo;
  alEnviar: (devolucion: DevolucionPrestamo) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const hoy = hoyLocal();
  const [fechaDevolucion, setFechaDevolucion] = useState(hoy);
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar({ fechaDevolucion, observaciones: observaciones.trim() });
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Registrar devolución" alCerrar={alCerrar}>
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
        <p className="m-0 font-semibold">
          {comprobante(prestamo.id)} · {nombreDe(prestamo.equipo)} · {prestamo.persona}
        </p>
        <Campo
          etiqueta="Fecha de devolución"
          tipo="date"
          valor={fechaDevolucion}
          alCambiar={setFechaDevolucion}
          requerido
          min={prestamo.fechaSalida}
          max={hoy}
          ayuda="Desde la salida hasta hoy."
        />
        <AreaTexto
          etiqueta="Observaciones (opcional)"
          valor={observaciones}
          alCambiar={setObservaciones}
          placeholder="Ejemplo: volvió con el cable y sin el estuche"
          ayuda="Cómo volvió el equipo."
          maxLength={LARGO_MAX_NOTA}
          requerido={false}
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            <Icono nombre="check" tamano={17} />
            {enviando ? 'Registrando…' : 'Registrar devolución'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
