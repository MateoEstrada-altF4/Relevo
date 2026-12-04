import { fechaCorta } from './formato.ts';
import type { Rol } from './useSesion.ts';

// Lo que el servidor entrega en GET /api/avisos (ver servidor/src/avisos/datos.ts).
export interface Aviso {
  id: number;
  tipo: 'prestamo_vencido' | 'mantenimiento_pendiente';
  // La fecha que venció o en la que tocaba el mantenimiento: «AAAA-MM-DD», sin hora ni zona.
  fechaReferencia: string;
  diasDeRetraso: number;
  equipo: { id: number; tipo: string; numero: number };
  // Solo en los avisos de préstamo vencido.
  prestamo: { id: number; persona: string } | null;
}

export type EstadoRevision = 'en_curso' | 'correcta' | 'fallida';

export interface UltimaRevision {
  iniciadoEn: string;
  estado: EstadoRevision;
  avisosCreados: number;
  // El mensaje de error de una corrida fallida. Solo llega al administrador; para los demás es null.
  error: string | null;
}

export interface ListaAvisos {
  avisos: Aviso[];
  total: number;
  ultimaRevision: UltimaRevision | null;
  // La zona horaria de la revisión: su hora se muestra en ella, no en la del navegador.
  zonaHoraria: string;
}

// Cuánto lleva atrasado un aviso: «7 días tarde» (préstamo), «toca hoy» o «venció el 28 nov»
// (mantenimiento). El estado nunca se dice solo con color: la píldora lleva además su texto.
export function textoRetraso(
  aviso: Pick<Aviso, 'tipo' | 'diasDeRetraso' | 'fechaReferencia'>,
): string {
  if (aviso.tipo === 'mantenimiento_pendiente') {
    return aviso.diasDeRetraso === 0
      ? 'toca hoy'
      : `venció el ${fechaCorta(aviso.fechaReferencia, false)}`;
  }
  const dias = aviso.diasDeRetraso;
  return `${dias} ${dias === 1 ? 'día' : 'días'} tarde`;
}

// Lo que anuncia el lector de pantalla en la barra lateral: «Avisos, 3 abiertos».
export function textoContador(total: number): string {
  if (total === 0) return 'Avisos';
  return `Avisos, ${total} ${total === 1 ? 'abierto' : 'abiertos'}`;
}

const TEXTO_ESTADO: Record<EstadoRevision, string> = {
  correcta: 'correcta',
  fallida: 'fallida',
  en_curso: 'en curso',
};

// «3 dic 2026, 06:00»: el día y la hora de un instante en una zona horaria. Intl hace la cuenta de la
// zona, así la hora no depende de la del navegador de quien mira.
export function fechaHoraEn(iso: string, zona: string): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zona,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  return `${fechaCorta(`${partes.year}-${partes.month}-${partes.day}`)}, ${partes.hour}:${partes.minute}`;
}

// «Última revisión: 3 dic 2026, 06:00 · correcta», o que todavía no hubo ninguna.
export function textoUltimaRevision(ultima: UltimaRevision | null, zona: string): string {
  if (ultima === null) return 'Aún no se ha revisado';
  return `Última revisión: ${fechaHoraEn(ultima.iniciadoEn, zona)} · ${TEXTO_ESTADO[ultima.estado]}`;
}

// La franja que avisa de una revisión fallida, distinta según el rol. El administrador ve el error
// y cómo reintentar; el encargado solo sabe que la lista puede estar incompleta (el detalle técnico
// no le llega). Sin franja si la última revisión salió bien, sigue en curso o no existe.
export function franjaDeFalla(
  rol: Rol,
  ultima: UltimaRevision | null,
): { nivel: 'error' | 'aviso'; texto: string } | null {
  if (ultima === null || ultima.estado !== 'fallida') return null;
  if (rol === 'administrador') {
    const detalle = ultima.error ?? 'sin detalle';
    return {
      nivel: 'error',
      texto: `La última revisión falló: ${detalle}. Pulsa «Revisar ahora» para reintentar.`,
    };
  }
  return {
    nivel: 'aviso',
    texto:
      'La última revisión falló, así que esta lista puede estar incompleta. Avisa al administrador.',
  };
}

// A dónde lleva un aviso: un préstamo vencido, a su detalle; un mantenimiento pendiente, a la
// sección donde se atiende (el administrador lo hace en Equipos; el encargado, en Inventario).
export function urlDeAviso(aviso: Pick<Aviso, 'tipo' | 'prestamo'>, rol: Rol): string {
  if (aviso.tipo === 'prestamo_vencido' && aviso.prestamo) return `/prestamos/${aviso.prestamo.id}`;
  return rol === 'administrador' ? '/equipos' : '/inventario';
}

// Lo que dice el botón «Revisar ahora» al terminar: cuántos avisos nuevos salieron.
export function textoRevisionHecha(avisosCreados: number): string {
  return `Revisión hecha: ${avisosCreados} ${avisosCreados === 1 ? 'aviso nuevo' : 'avisos nuevos'}`;
}
