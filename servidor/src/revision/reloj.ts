import type { ConsultaBd } from '../bd.ts';
import { mensajeDe } from '../errores.ts';
import { revisar } from './revisar.ts';

const CADA_MINUTO_MS = 60_000;

// El día y la hora de un instante en una zona horaria: «2026-12-03» y los segundos desde la
// medianoche local. Intl hace la cuenta de la zona (sin librerías, y sin depender de la zona
// del servidor).
function enZona(instante: Date, zona: string): { dia: string; segundos: number } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zona,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(instante)
      .map(({ type, value }) => [type, value]),
  );
  return {
    dia: `${partes.year}-${partes.month}-${partes.day}`,
    segundos: Number(partes.hour) * 3600 + Number(partes.minute) * 60 + Number(partes.second),
  };
}

// «HH:MM» o «HH:MM:SS» (la base devuelve la hora con segundos) → segundos desde la medianoche.
function segundosDe(hora: string): number {
  const [horas, minutos, segundos] = hora.split(':').map(Number);
  return horas * 3600 + minutos * 60 + (segundos ?? 0);
}

// ¿Toca revisar ahora? Sí cuando, en la zona de la revisión, la hora local ya alcanzó la
// configurada y todavía no hubo ninguna corrida de ESE día local **a la hora configurada o después**.
// Una corrida de cualquier estado cuenta (también la fallida: el reintento es el del día siguiente),
// pero una corrida manual anterior a la hora (a las 05:30, por ejemplo) no: no debe impedir la
// programada de las 06:00. Ese mismo chequeo sirve de recuperación: si el servidor estuvo apagado a
// las 06:00 y arranca a las 09:00, revisa al arrancar.
export function debeRevisar(entrada: {
  ahora: Date;
  horaRevision: string;
  zona: string;
  ultimaCorrida: Date | null;
}): boolean {
  const { ahora, horaRevision, zona, ultimaCorrida } = entrada;
  const local = enZona(ahora, zona);
  if (local.segundos < segundosDe(horaRevision)) return false;
  if (ultimaCorrida === null) return true;
  const corrida = enZona(ultimaCorrida, zona);
  const cuentaComoDeHoy = corrida.dia === local.dia && corrida.segundos >= segundosDe(horaRevision);
  return !cuentaComoDeHoy;
}

// Lee la hora y la zona configuradas, la última corrida y la hora actual, y decide con debeRevisar.
// Todo sale de UNA consulta: así la decisión usa el mismo reloj que las demás cuentas de la base
// (el reloj de Node puede ir distinto al de PostgreSQL). `ahora` solo se pasa en las pruebas.
export async function tocaRevisar(bd: ConsultaBd, ahora?: Date): Promise<boolean> {
  const { rows } = await bd.query<{
    hora_revision: string;
    zona_horaria: string;
    ultima: Date | null;
    ahora: Date;
  }>(
    `select hora_revision::text as hora_revision, zona_horaria,
            (select max(iniciado_en) from ejecucion_revision) as ultima, now() as ahora
       from configuracion`,
  );
  return debeRevisar({
    ahora: ahora ?? rows[0].ahora,
    horaRevision: rows[0].hora_revision,
    zona: rows[0].zona_horaria,
    ultimaCorrida: rows[0].ultima,
  });
}

// Una corrida «en curso» de hace más de `minutos` (10 por defecto) se quedó a medias: se cayó la
// conexión o se cerró el servidor mientras corría. Se cierra como «fallida» para que la base y la
// pantalla digan la verdad en vez de «en curso» todo el día. Devuelve cuántas cerró.
// Los 10 minutos son una estimación: una corrida legítima más lenta queda marcada como fallida, y
// `revisar` la corrige a «correcta» (y sin error) cuando por fin termina.
export async function cerrarCorridasAtascadas(bd: ConsultaBd, minutos = 10): Promise<number> {
  const { rows } = await bd.query<{ id: number }>(
    `update ejecucion_revision
        set estado = 'fallida', finalizado_en = now(),
            error = 'La revisión no terminó (se interrumpió)'
      where estado = 'en_curso' and iniciado_en < now() - make_interval(mins => $1::int)
      returning id`,
    [minutos],
  );
  return rows.length;
}

// El reloj de la revisión diaria: cada minuto pregunta si ya toca y, si sí, revisa. No hay que
// calcular «la próxima vez» (se descuadraría si el equipo se suspende). Una vuelta no empieza si la
// anterior sigue en marcha, y cualquier error se anota en el registro del servidor sin tumbarlo.
// Devuelve la función que lo detiene.
export function iniciarReloj(
  bd: ConsultaBd,
  opciones: { cadaMs?: number; ahora?: () => Date } = {},
): () => void {
  const { cadaMs = CADA_MINUTO_MS, ahora } = opciones;
  let enCurso = false;
  const temporizador = setInterval(() => {
    if (enCurso) return;
    enCurso = true;
    void (async () => {
      try {
        await cerrarCorridasAtascadas(bd);
        if (await tocaRevisar(bd, ahora?.())) await revisar(bd);
      } catch (error) {
        console.error('Revisión diaria:', mensajeDe(error));
      } finally {
        enCurso = false;
      }
    })();
  }, cadaMs);
  // El reloj no debe impedir que el proceso termine.
  temporizador.unref();
  return () => clearInterval(temporizador);
}
