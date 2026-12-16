import { dosCifras, NOMBRE_ESTADO, textoMantenimiento } from '../formato.ts';
import type { EstadoEquipo } from '../useEquipos.ts';

// El pie de la tarjeta lleva el color del estado, y además su nombre en texto.
const PIE: Record<EstadoEquipo, string> = {
  disponible: 'bg-rl-verde text-rl-tinta',
  prestado: 'bg-rl-celeste text-rl-teal',
  en_mantenimiento: 'bg-rl-arena text-rl-tinta',
  de_baja: 'bg-[#e9e8ef] text-rl-suave',
};

// El pie a medida de quien mira un equipo desde el rol usuario: en vez del estado del inventario
// dice lo que importa a esa persona («Lo tienes tú», «Solicitar»). `fondo` elige el color: el de un
// estado de equipo, o «aviso» (naranja) para lo vencido.
export interface PieDeTarjeta {
  titulo: string;
  detalle: string;
  fondo: EstadoEquipo | 'aviso';
}

const FONDO_AVISO = 'bg-rl-aviso text-rl-tinta';

// La etiqueta del equipo: su tipo, su número grande y su estado. La usa el inventario del
// encargado y la vista previa del formulario del administrador.
export default function TarjetaEquipo({
  tipo,
  numero,
  estado,
  ultimoMantenimiento = null,
  proximoMantenimiento,
  tieneHistorial = false,
  grande = false,
  pie,
}: {
  tipo: string;
  numero: number | null;
  estado: EstadoEquipo;
  ultimoMantenimiento?: string | null;
  proximoMantenimiento: string | null;
  tieneHistorial?: boolean;
  grande?: boolean;
  pie?: PieDeTarjeta;
}) {
  const segundaLinea =
    estado === 'de_baja'
      ? tieneHistorial
        ? 'con historial'
        : ''
      : textoMantenimiento(ultimoMantenimiento, proximoMantenimiento);

  return (
    <div className="relative flex flex-col overflow-hidden rounded-[7px] border border-rl-linea bg-white text-rl-tinta">
      <span
        aria-hidden="true"
        className="absolute top-[9px] left-[9px] size-[9px] rounded-full border border-[#bdbacd] bg-rl-fondo"
      />
      <span
        aria-hidden="true"
        className="absolute top-[9px] right-[9px] size-[9px] rounded-full border border-[#bdbacd] bg-rl-fondo"
      />
      <div className="px-6 pt-3.5 text-center font-datos text-[13px] font-semibold tracking-[0.14em] text-rl-suave uppercase">
        {tipo}
      </div>
      <div
        className={`pt-0.5 pb-1.5 text-center font-display leading-none font-black tabular-nums [font-stretch:66%] ${
          grande ? 'text-[150px]' : 'text-[104px]'
        } ${estado === 'de_baja' ? 'text-rl-indigo/55' : 'text-rl-indigo'} ${numero === null ? 'opacity-30' : ''}`}
      >
        {dosCifras(numero)}
      </div>
      <div
        className={`flex min-h-[38px] flex-col justify-center px-3 py-2 ${
          pie ? (pie.fondo === 'aviso' ? FONDO_AVISO : PIE[pie.fondo]) : PIE[estado]
        }`}
      >
        <span className="text-[13px] leading-tight font-bold">
          {pie ? pie.titulo : NOMBRE_ESTADO[estado]}
        </span>
        {(pie ? pie.detalle : segundaLinea) && (
          <span className="text-[12.5px] leading-tight">{pie ? pie.detalle : segundaLinea}</span>
        )}
      </div>
    </div>
  );
}
