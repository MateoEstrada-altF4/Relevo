import { Icono } from './Iconos.tsx';

// Caja de búsqueda de equipos, compartida por la tabla del administrador y el inventario del
// encargado.
export default function Buscador({
  valor,
  alCambiar,
}: {
  valor: string;
  alCambiar: (valor: string) => void;
}) {
  return (
    <div className="relative w-full max-w-[340px] min-w-[240px]">
      <span className="pointer-events-none absolute top-3.5 left-3 text-rl-suave">
        <Icono nombre="lupa" tamano={18} />
      </span>
      <label htmlFor="buscar-equipo" className="sr-only">
        Buscar equipo
      </label>
      <input
        id="buscar-equipo"
        type="text"
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        placeholder="Buscar equipo"
        className="min-h-11 w-full rounded-lg border border-rl-entrada bg-white pr-3 pl-[38px]"
      />
    </div>
  );
}
