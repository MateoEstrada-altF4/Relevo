import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alerta, Boton, Campo, Selector, Titulo } from './components/Controles.tsx';
import { nombreDe } from './formato.ts';
import { Icono } from './components/Iconos.tsx';
import TarjetaEquipo from './components/TarjetaEquipo.tsx';
import { LARGO_MAX_SERIE } from './useEquipos.ts';
import type { CuerpoEquipo, Equipo } from './useEquipos.ts';

// Los campos del formulario son texto; al enviar se convierten a lo que espera el servidor.
function aNumero(texto: string): number | null {
  const limpio = texto.trim();
  return limpio === '' ? null : Number(limpio);
}

function aTextoONulo(texto: string): string | null {
  const limpio = texto.trim();
  return limpio === '' ? null : limpio;
}

// Página para crear un equipo (sin `inicial`) o editar uno. A la derecha se ve cómo quedará
// su tarjeta en el inventario. Solo avisa de lo básico: el servidor repite todas las
// comprobaciones. `alEnviar` devuelve null si salió bien, o el mensaje de error.
export default function FormularioEquipo({
  tipos,
  inicial,
  alEnviar,
  alVolver,
}: {
  tipos: string[];
  inicial?: Equipo;
  alEnviar: (cuerpo: CuerpoEquipo) => Promise<string | null>;
  alVolver: () => void;
}) {
  const [tipo, setTipo] = useState(inicial?.tipo ?? tipos[0] ?? '');
  const [numero, setNumero] = useState(inicial ? String(inicial.numero) : '');
  const [numeroSerie, setNumeroSerie] = useState(inicial?.numeroSerie ?? '');
  const [proximo, setProximo] = useState(inicial?.proximoMantenimiento ?? '');
  const [frecuencia, setFrecuencia] = useState(
    inicial?.frecuenciaMantenimientoMeses ? String(inicial.frecuenciaMantenimientoMeses) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const numeroElegido = aNumero(numero);
    const resultado = await alEnviar({
      tipo,
      // Vacío al crear: el servidor asigna el siguiente número libre del tipo.
      ...(numeroElegido === null ? {} : { numero: numeroElegido }),
      numeroSerie: aTextoONulo(numeroSerie),
      frecuenciaMantenimientoMeses: aNumero(frecuencia),
      proximoMantenimiento: aTextoONulo(proximo),
    });
    // Si salió bien, esta página se cierra; solo se actualiza el estado al fallar.
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <button
          type="button"
          onClick={alVolver}
          className="inline-flex min-h-7 items-center gap-1.5 self-start text-[13.5px] font-semibold text-rl-suave hover:underline"
        >
          <Icono nombre="atras" tamano={16} />
          Equipos
        </button>
        <Titulo>{inicial ? `Editar ${nombreDe(inicial)}` : 'Nuevo equipo'}</Titulo>
      </header>

      <div className="flex flex-wrap items-start gap-5.5">
        <section className="min-w-0 flex-[3_1_460px] rounded-[10px] border border-rl-linea bg-white p-[22px]">
          <form onSubmit={enviar} className="flex flex-col gap-[18px]">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-[18px]">
              <Selector etiqueta="Tipo" valor={tipo} alCambiar={setTipo} opciones={tipos} />
              <Campo
                etiqueta="Número"
                tipo="number"
                valor={numero}
                alCambiar={setNumero}
                requerido={inicial !== undefined}
                ayuda={
                  inicial
                    ? 'No se puede repetir dentro del mismo tipo.'
                    : 'No se puede repetir dentro del mismo tipo. Vacío: se asigna el siguiente.'
                }
              />
            </div>
            <Campo
              etiqueta="Número de serie"
              tipo="text"
              valor={numeroSerie}
              alCambiar={setNumeroSerie}
              maxLength={LARGO_MAX_SERIE}
              ayuda="Opcional. Los cables no suelen tener."
            />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-[18px]">
              <Campo
                etiqueta="Próximo mantenimiento"
                tipo="date"
                valor={proximo}
                alCambiar={setProximo}
              />
              <Campo
                etiqueta="Frecuencia (meses)"
                tipo="number"
                valor={frecuencia}
                alCambiar={setFrecuencia}
                ayuda="Opcional. Cada cuántos meses toca el mantenimiento."
              />
            </div>
            <Alerta mensaje={error} />
            <div className="flex flex-wrap items-center gap-3">
              <Boton type="submit" disabled={enviando}>
                <Icono nombre="check" tamano={17} />
                {enviando ? 'Guardando…' : 'Guardar equipo'}
              </Boton>
              <Boton variante="texto" onClick={alVolver} disabled={enviando}>
                Cancelar
              </Boton>
            </div>
          </form>
        </section>

        <div className="flex max-w-[300px] flex-[1_1_240px] flex-col gap-2.5">
          <div className="font-datos text-[11.5px] font-medium tracking-[0.08em] text-rl-suave uppercase">
            Así se verá en el inventario
          </div>
          <TarjetaEquipo
            tipo={tipo}
            numero={aNumero(numero)}
            estado={inicial?.estado ?? 'disponible'}
            ultimoMantenimiento={inicial?.ultimoMantenimiento ?? null}
            proximoMantenimiento={aTextoONulo(proximo)}
            tieneHistorial={inicial?.tieneHistorial}
            grande
          />
        </div>
      </div>
    </>
  );
}
