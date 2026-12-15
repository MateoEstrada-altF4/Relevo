import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alerta, AreaTexto, Boton, Campo } from './components/Controles.tsx';
import { Icono } from './components/Iconos.tsx';
import Modal from './components/Modal.tsx';
import { fechaLarga, nombreDe } from './formato.ts';
import type { MiPrestamo } from './misPrestamos.ts';
import { sumarDias } from './prestamos.ts';
import { LARGO_MAX_TEXTO, problemaDeMasTiempo } from './solicitudes.ts';

// Pedir más tiempo (boceto 43): la ventana que se abre sobre «Mi préstamo». Pide la nueva fecha de
// devolución y el motivo. Mientras el encargado responde, la fecha de ahora sigue valiendo. `alEnviar`
// devuelve null si salió bien (la pantalla que la abre se encarga de salir) o el mensaje de error del
// servidor, que se muestra aquí sin cerrar la ventana.
export default function DialogoMasTiempo({
  prestamo,
  alEnviar,
  alCerrar,
}: {
  prestamo: MiPrestamo;
  alEnviar: (datos: { fechaHasta: string; motivo: string }) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [fechaHasta, setFechaHasta] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const problema = problemaDeMasTiempo({ fechaHasta, motivo }, prestamo.fechaPrevista);
    if (problema !== null) {
      setError(problema);
      return;
    }
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar({ fechaHasta, motivo });
    // Si salió bien, la pantalla navega y esta ventana desaparece; solo se queda si falló.
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={`Pedir más tiempo para ${nombreDe(prestamo.equipo)}`} alCerrar={alCerrar}>
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
        <Campo
          etiqueta="Nueva fecha de devolución"
          tipo="date"
          valor={fechaHasta}
          alCambiar={setFechaHasta}
          requerido
          min={sumarDias(prestamo.fechaPrevista, 1)}
          ayuda="Debe ser posterior al vencimiento actual."
        />
        <AreaTexto
          etiqueta="Motivo"
          valor={motivo}
          alCambiar={setMotivo}
          placeholder="Ejemplo: la presentación se movió a la próxima semana"
          maxLength={LARGO_MAX_TEXTO}
        />
        <p className="m-0 flex items-start gap-2.5 rounded-lg bg-rl-celeste px-3.5 py-3 text-sm text-rl-teal">
          <span className="mt-0.5 flex-none">
            <Icono nombre="reloj" tamano={17} />
          </span>
          Mientras el encargado responde, tu fecha sigue siendo el{' '}
          {fechaLarga(prestamo.fechaPrevista, false)}.
        </p>
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            <Icono nombre="check" tamano={17} />
            {enviando ? 'Enviando…' : 'Enviar solicitud'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
