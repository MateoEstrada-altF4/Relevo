import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Icono } from './Iconos.tsx';

// Ventana emergente sobre la pantalla. Usa el <dialog> del navegador, que ya se encarga de
// dejar el foco dentro de la ventana, cerrarla con Escape y atenuar el resto de la página.
// "tono" cambia solo la cabecera: "aviso" la pinta de naranja, para lo que salió distinto de lo
// esperado (boceto 08, "acaba de salir"). Por defecto queda como siempre.
const CABECERA = {
  normal: 'px-6 pt-6 sm:px-7 sm:pt-7',
  aviso: 'bg-[#ff8257] px-6 py-5 sm:px-7',
} as const;

export default function Modal({
  titulo,
  alCerrar,
  tono = 'normal',
  children,
}: {
  titulo: string;
  alCerrar: () => void;
  tono?: keyof typeof CABECERA;
  children: ReactNode;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();

  useEffect(() => {
    const elemento = dialogo.current;
    if (elemento && !elemento.open) elemento.showModal();
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={idTitulo}
      onClose={alCerrar}
      // Un clic en el fondo oscuro (que pertenece al propio <dialog>) también la cierra.
      onClick={(evento) => {
        if (evento.target === dialogo.current) dialogo.current?.close();
      }}
      className="m-auto w-[min(560px,calc(100vw-32px))] rounded-xl border-0 p-0 text-rl-tinta shadow-2xl backdrop:bg-black/50"
    >
      <div className={`flex items-start justify-between gap-4 ${CABECERA[tono]}`}>
        <h2
          id={idTitulo}
          className="font-display text-2xl leading-tight font-extrabold tracking-tight [font-stretch:125%]"
        >
          {titulo}
        </h2>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={() => dialogo.current?.close()}
          className={`-mt-1 -mr-2 flex size-11 flex-none items-center justify-center rounded-lg ${
            tono === 'aviso' ? 'text-rl-tinta hover:bg-black/10' : 'text-rl-suave hover:bg-rl-hover'
          }`}
        >
          <Icono nombre="cerrar" />
        </button>
      </div>
      <div className="flex flex-col gap-4 px-6 pt-4 pb-6 sm:px-7 sm:pb-7">{children}</div>
    </dialog>
  );
}
