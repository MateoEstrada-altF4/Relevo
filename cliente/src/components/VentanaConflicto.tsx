import { haceCuanto } from '../prestamos.ts';
import type { ConflictoPrestamo } from '../prestamos.ts';
import { Boton } from './Controles.tsx';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';

// "Alguien se te adelantó" (boceto 08). Sale cuando el registro choca con otro préstamo del
// mismo equipo: dice quién ganó la carrera y que el intento no se guardó. Cerrarla por
// cualquier camino (botón, X, Escape, clic fuera) es "Elegir otro equipo". El aviso "la lista
// ya está actualizada" solo sale si la recarga salió bien: si falló, detrás queda Reintentar.
export default function VentanaConflicto({
  equipo,
  conflicto,
  intento,
  listaActualizada,
  alVerPrestamo,
  alCerrar,
}: {
  equipo: string;
  conflicto: ConflictoPrestamo;
  intento: string;
  listaActualizada: boolean;
  alVerPrestamo: () => void;
  alCerrar: () => void;
}) {
  return (
    <Modal titulo={`${equipo} acaba de salir`} tono="aviso" alCerrar={alCerrar}>
      <p className="m-0 leading-relaxed">
        {conflicto.registradoPor} la registró {haceCuanto(conflicto.creadoEn)} para{' '}
        {conflicto.persona}. Tu préstamo no se guardó, así que el equipo sigue con un solo
        responsable.
      </p>

      <div className="flex items-center justify-between gap-4 rounded-lg bg-rl-hover px-4 py-3">
        <div className="min-w-0">
          <p className="m-0 font-datos text-[11.5px] tracking-[0.1em] text-rl-suave uppercase">
            Registró primero
          </p>
          <strong className="block truncate">{conflicto.persona}</strong>
        </div>
        <div className="min-w-0 text-right">
          <p className="m-0 font-datos text-[11.5px] tracking-[0.1em] text-rl-suave uppercase">
            Tu intento
          </p>
          <strong className="block truncate line-through">{intento}</strong>
        </div>
      </div>

      {listaActualizada && (
        <p className="m-0 flex items-center gap-2 rounded-lg bg-rl-celeste px-4 py-3 text-sm">
          <Icono nombre="check" tamano={18} />
          La lista de equipos disponibles ya está actualizada.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <Boton variante="secundario" onClick={alVerPrestamo}>
          Ver préstamo actual
        </Boton>
        <Boton onClick={alCerrar}>Elegir otro equipo</Boton>
      </div>
    </Modal>
  );
}
