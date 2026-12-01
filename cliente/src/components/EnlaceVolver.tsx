import { Link } from 'react-router';
import { Icono } from './Iconos.tsx';

// El enlace "← Sección" arriba del título de una subpágina (registrar, detalle).
export default function EnlaceVolver({ a, texto }: { a: string; texto: string }) {
  return (
    <Link
      to={a}
      className="inline-flex min-h-7 items-center gap-1.5 self-start text-[13.5px] font-semibold text-rl-suave hover:underline"
    >
      <Icono nombre="atras" tamano={16} />
      {texto}
    </Link>
  );
}
