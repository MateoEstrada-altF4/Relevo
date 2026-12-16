import { ROLES_ELEGIBLES } from '../cuentas.ts';
import { NOMBRE_ROL } from '../useSesion.ts';
import type { Rol } from '../useSesion.ts';

// Las tarjetas para elegir el rol de una cuenta (boceto 27): cada una dice qué puede hacer.
// Es un grupo de botones de radio, así que se maneja también con el teclado.
export default function SelectorRol({
  valor,
  alCambiar,
  deshabilitado = false,
}: {
  valor: Rol;
  alCambiar: (rol: Rol) => void;
  deshabilitado?: boolean;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" disabled={deshabilitado}>
      <legend className="mb-1.5 p-0 text-[13.5px] font-semibold">Rol</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(160px,100%),1fr))] gap-3">
        {ROLES_ELEGIBLES.map(({ rol, descripcion }) => (
          <label
            key={rol}
            className={`flex cursor-pointer flex-col gap-1 rounded-[10px] border-2 p-3.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acento ${
              valor === rol ? 'border-acento bg-rl-celeste' : 'border-rl-linea bg-white'
            }`}
          >
            <input
              type="radio"
              name="rol"
              value={rol}
              checked={valor === rol}
              onChange={() => alCambiar(rol)}
              className="sr-only"
            />
            <strong>{NOMBRE_ROL[rol]}</strong>
            <span className="text-[13px] leading-snug">{descripcion}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
