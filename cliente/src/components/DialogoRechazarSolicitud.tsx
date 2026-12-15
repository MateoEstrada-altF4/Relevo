import { useState } from 'react';
import type { FormEvent } from 'react';
import { nombreDe } from '../formato.ts';
import { LARGO_MAX_TEXTO, problemaDeRechazo } from '../solicitudes.ts';
import type { Solicitud } from '../solicitudes.ts';
import { Alerta, AreaTexto, Boton } from './Controles.tsx';
import Modal from './Modal.tsx';

// Rechazar una solicitud con una explicación. La razón es obligatoria porque quien pidió la lee en
// «Mis solicitudes» y necesita saber por qué. `alEnviar` devuelve null si salió bien (la pantalla que
// la abre se encarga de cerrarla) o el mensaje de error del servidor (por ejemplo, que otra persona
// ya la respondió), que se muestra aquí sin perder lo escrito.
export default function DialogoRechazarSolicitud({
  solicitud,
  alEnviar,
  alCerrar,
}: {
  solicitud: Solicitud;
  alEnviar: (respuesta: string) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [respuesta, setRespuesta] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const problema = problemaDeRechazo(respuesta);
    if (problema !== null) {
      setError(problema);
      return;
    }
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar(respuesta.trim());
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Rechazar solicitud" alCerrar={alCerrar}>
      <form onSubmit={(evento) => void enviar(evento)} className="flex flex-col gap-4">
        <p className="m-0 font-semibold">
          {solicitud.persona.nombre} · {nombreDe(solicitud.equipo)}
        </p>
        <AreaTexto
          etiqueta="Razón del rechazo"
          valor={respuesta}
          alCambiar={setRespuesta}
          placeholder="Ejemplo: el equipo ya está comprometido en esas fechas"
          ayuda="Obligatoria. La persona la lee en «Mis solicitudes»."
          maxLength={LARGO_MAX_TEXTO}
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante="peligro" type="submit" disabled={enviando}>
            {enviando ? 'Rechazando…' : 'Rechazar solicitud'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
