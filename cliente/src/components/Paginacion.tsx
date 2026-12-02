import { Boton } from './Controles.tsx';

// Anterior / Siguiente con la página actual. No se dibuja si todo cabe en una sola página.
export default function Paginacion({
  pagina,
  paginas,
  alIr,
}: {
  pagina: number;
  paginas: number;
  alIr: (pagina: number) => void;
}) {
  if (paginas <= 1) return null;
  return (
    <nav aria-label="Páginas" className="flex flex-wrap items-center justify-center gap-3">
      <Boton variante="texto" disabled={pagina <= 1} onClick={() => alIr(pagina - 1)}>
        Anterior
      </Boton>
      <span aria-current="page" className="text-sm text-rl-suave">
        Página {pagina} de {paginas}
      </span>
      <Boton variante="texto" disabled={pagina >= paginas} onClick={() => alIr(pagina + 1)}>
        Siguiente
      </Boton>
    </nav>
  );
}
