import { Icono } from './Iconos.tsx';

// Caja de búsqueda, compartida por la tabla del administrador, el inventario del encargado y
// la lista de préstamos. `texto` es lo que se lee dentro de la caja y lo que anuncia el lector
// de pantalla.
export default function Buscador({
  valor,
  alCambiar,
  texto = 'Buscar equipo',
}: {
  valor: string;
  alCambiar: (valor: string) => void;
  texto?: string;
}) {
  return (
    <div className="relative w-full max-w-[340px] min-w-[240px]">
      <span className="pointer-events-none absolute top-3.5 left-3 text-rl-suave">
        <Icono nombre="lupa" tamano={18} />
      </span>
      <label htmlFor="buscar-equipo" className="sr-only">
        {texto}
      </label>
      <input
        id="buscar-equipo"
        type="text"
        value={valor}
        onChange={(evento) => alCambiar(evento.target.value)}
        placeholder={texto}
        className="min-h-11 w-full rounded-lg border border-rl-entrada bg-white pr-3 pl-[38px]"
      />
    </div>
  );
}
