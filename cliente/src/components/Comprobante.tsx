import { fechaCorta } from '../formato.ts';
import { comprobante, diasEntre } from '../prestamos.ts';

// El comprobante del préstamo (bocetos 07 y 09): vista previa en el formulario y resumen al
// registrarlo. Sin `id` todavía no tiene número.
export default function Comprobante({
  id,
  equipo,
  persona,
  entrega,
  fechaSalida,
  fechaPrevista,
}: {
  id: number | null;
  equipo: string;
  persona: string;
  entrega: string;
  fechaSalida: string;
  fechaPrevista: string;
}) {
  const fechasValidas = fechaSalida !== '' && fechaPrevista > fechaSalida;
  const dias = fechasValidas ? diasEntre(fechaSalida, fechaPrevista) : null;
  return (
    <article
      aria-label="Comprobante de préstamo"
      className="overflow-hidden rounded-[14px] border border-rl-linea bg-white shadow-sm"
    >
      <header className="bg-acento px-6 py-5 font-datos text-white">
        <p className="m-0 text-[12px] tracking-[0.12em] uppercase opacity-85">
          Comprobante de préstamo
        </p>
        <p className="m-0 mt-1 text-lg font-semibold">{comprobante(id)}</p>
      </header>
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-4 px-6 py-5">
        <Dato titulo="Equipo" valor={equipo || '—'} />
        <Dato
          titulo="Duración"
          valor={dias === null ? '—' : `${dias} ${dias === 1 ? 'día' : 'días'}`}
        />
        <Dato titulo="Sale" valor={fechaCorta(fechaSalida || null, false)} />
        <Dato titulo="Vuelve" valor={fechasValidas ? fechaCorta(fechaPrevista, false) : '—'} />
      </dl>
      <div className="mx-6 border-t border-dashed border-rl-linea" />
      <dl className="m-0 grid grid-cols-2 gap-x-6 px-6 py-4">
        <Dato titulo="Entrega" valor={entrega} pequeno />
        <Dato titulo="Recibe" valor={persona.trim() || '—'} pequeno />
      </dl>
    </article>
  );
}

function Dato({
  titulo,
  valor,
  pequeno = false,
}: {
  titulo: string;
  valor: string;
  pequeno?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="font-datos text-[11.5px] tracking-[0.1em] text-rl-suave uppercase">
        {titulo}
      </dt>
      <dd
        className={`m-0 font-bold [overflow-wrap:anywhere] ${pequeno ? 'text-[15px]' : 'text-[22px]'}`}
      >
        {valor}
      </dd>
    </div>
  );
}
