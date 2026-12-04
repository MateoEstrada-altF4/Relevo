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
// configurada y todavía no hubo ninguna corrida ese mismo día local. Una corrida de cualquier
// estado cuenta (también la fallida: el reintento es otro asunto, y mañana vuelve a buscar todo).
// Ese mismo chequeo sirve de recuperación: si el servidor estuvo apagado a las 06:00 y arranca a
// las 09:00, revisa al arrancar.
export function debeRevisar(entrada: {
  ahora: Date;
  horaRevision: string;
  zona: string;
  ultimaCorrida: Date | null;
}): boolean {
  const { ahora, horaRevision, zona, ultimaCorrida } = entrada;
  const local = enZona(ahora, zona);
  if (local.segundos < segundosDe(horaRevision)) return false;
  return ultimaCorrida === null || enZona(ultimaCorrida, zona).dia !== local.dia;
}

// Lee la hora y la zona configuradas y la última corrida, y decide con debeRevisar.
export async function tocaRevisar(bd: ConsultaBd, ahora: Date): Promise<boolean> {
  const { rows: configuracion } = await bd.query<{ hora_revision: string; zona_horaria: string }>(
    `select hora_revision::text as hora_revision, zona_horaria from configuracion`,
  );
  const { rows: corridas } = await bd.query<{ ultima: Date | null }>(
    `select max(iniciado_en) as ultima from ejecucion_revision`,
  );
  return debeRevisar({
    ahora,
    horaRevision: configuracion[0].hora_revision,
    zona: configuracion[0].zona_horaria,
    ultimaCorrida: corridas[0].ultima,
  });
}

// El reloj de la revisión diaria: cada minuto pregunta si ya toca y, si sí, revisa. No hay que
// calcular «la próxima vez» (se descuadraría si el equipo se suspende). Una vuelta no empieza si la
// anterior sigue en marcha, y cualquier error se anota en el registro del servidor sin tumbarlo.
// Devuelve la función que lo detiene.
export function iniciarReloj(
  bd: ConsultaBd,
  opciones: { cadaMs?: number; ahora?: () => Date } = {},
): () => void {
  const { cadaMs = CADA_MINUTO_MS, ahora = () => new Date() } = opciones;
  let enCurso = false;
  const temporizador = setInterval(() => {
    if (enCurso) return;
    enCurso = true;
    void (async () => {
      try {
        if (await tocaRevisar(bd, ahora())) await revisar(bd);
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
