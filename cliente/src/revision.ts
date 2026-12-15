import { fechaCorta } from './formato.ts';
import { hoyLocal, sumarDias } from './prestamos.ts';

// La revisión diaria desde la pantalla del administrador: su programación (GET/PUT
// /api/configuracion/revision) y la bitácora de corridas (GET /api/revision/ejecuciones). Aquí vive
// lo que la pantalla necesita para contarlo con palabras: sin React, para probarlo con valores
// sueltos. Quien decide de verdad es el servidor.

export interface ConfiguracionRevision {
  // «HH:MM»: la hora LOCAL de `zonaHoraria`, no la del navegador.
  hora: string;
  zonaHoraria: string;
  actualizadoEn: string;
}

export interface Ejecucion {
  id: number;
  iniciadoEn: string;
  finalizadoEn: string | null;
  estado: 'en_curso' | 'correcta' | 'fallida';
  prestamosVencidos: number;
  mantenimientosPendientes: number;
  avisosCreados: number;
  error: string | null;
}

export interface PaginaEjecuciones {
  ejecuciones: Ejecucion[];
  total: number;
  pagina: number;
  paginas: number;
}

const FORMATO_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// ¿Conoce el navegador esa zona? Es solo un aviso previo: el servidor la comprueba también
// contra PostgreSQL.
function zonaConocida(zona: string): boolean {
  try {
    new Intl.DateTimeFormat('es', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

// El primer problema de la programación, o null si está bien.
export function problemaDeProgramacion(hora: string, zona: string): string | null {
  if (!FORMATO_HORA.test(hora)) return 'La hora debe ser HH:MM, de 00:00 a 23:59';
  if (!/^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/i.test(zona.trim()) || !zonaConocida(zona.trim())) {
    return 'La zona horaria no es válida (por ejemplo: America/Guatemala)';
  }
  return null;
}

// El día («AAAA-MM-DD») y los segundos desde la medianoche de un instante en una zona horaria.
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

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// «sábado 7 nov, 06:00»: la próxima vez que toca revisar. Es hoy si en la zona de la revisión
// todavía no llegó la hora; si ya pasó, mañana. (Si hoy aún no hubo corrida, el reloj del
// servidor revisa en el siguiente minuto; esto cuenta el caso normal.) La fecha es la de la zona
// de la revisión, no la del navegador.
export function textoProximaRevision(ahora: Date, hora: string, zona: string): string {
  const local = enZona(ahora, zona);
  const [horas, minutos] = hora.split(':').map(Number);
  const dia = local.segundos < horas * 3600 + minutos * 60 ? local.dia : sumarDias(local.dia, 1);
  const [anio, mes, numero] = dia.split('-').map(Number);
  const nombreDia = DIAS[new Date(Date.UTC(anio, mes - 1, numero)).getUTCDay()];
  return `${nombreDia} ${fechaCorta(dia, false)}, ${hora}`;
}

const dos = (n: number) => String(n).padStart(2, '0');

// «06:00:02»: la hora local de quien mira (el instante se guarda en UTC).
export function horaCompleta(iso: string): string {
  const momento = new Date(iso);
  return `${dos(momento.getHours())}:${dos(momento.getMinutes())}:${dos(momento.getSeconds())}`;
}

// «6 nov»: el día local de quien mira.
export function diaDeEjecucion(iso: string): string {
  return fechaCorta(hoyLocal(new Date(iso)), false);
}

// «1,4 s»: lo que tardó la corrida; null si aún no termina.
export function duracionTexto(e: Pick<Ejecucion, 'iniciadoEn' | 'finalizadoEn'>): string | null {
  if (e.finalizadoEn === null) return null;
  const segundos = (new Date(e.finalizadoEn).getTime() - new Date(e.iniciadoEn).getTime()) / 1000;
  return `${segundos.toFixed(1).replace('.', ',')} s`;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// Lo que encontró la corrida, en una línea para la tabla.
export function detalleDeEjecucion(e: Ejecucion): string {
  if (e.estado === 'fallida') return e.error ?? 'La revisión falló';
  if (e.estado === 'en_curso') return 'En curso';
  if (e.prestamosVencidos === 0 && e.mantenimientosPendientes === 0) return 'Sin novedades';
  const partes = [];
  if (e.prestamosVencidos > 0) {
    partes.push(plural(e.prestamosVencidos, 'préstamo vencido', 'préstamos vencidos'));
  }
  if (e.mantenimientosPendientes > 0) {
    partes.push(
      plural(e.mantenimientosPendientes, 'mantenimiento pendiente', 'mantenimientos pendientes'),
    );
  }
  return partes.join(' · ');
}

export interface LineaDeEjecucion {
  hora: string;
  texto: string;
  marca: string;
  // El tono de la marca: la pantalla lo pinta; nunca es lo único que lo dice.
  tono: 'ok' | 'aviso' | 'error';
}

// El «registro» de una corrida, línea por línea, como en el boceto 28. Solo hay lo que la base
// guarda: cuándo empezó y terminó y cuánto encontró.
export function lineasDeEjecucion(e: Ejecucion): LineaDeEjecucion[] {
  const inicio = horaCompleta(e.iniciadoEn);
  const fin = e.finalizadoEn === null ? inicio : horaCompleta(e.finalizadoEn);
  const lineas: LineaDeEjecucion[] = [
    { hora: inicio, texto: 'Revisión iniciada', marca: 'ok', tono: 'ok' },
  ];
  if (e.estado === 'fallida') {
    lineas.push({
      hora: fin,
      texto: e.error ?? 'La revisión falló',
      marca: 'falló',
      tono: 'error',
    });
    return lineas;
  }
  if (e.estado === 'en_curso') return lineas;
  lineas.push(
    {
      hora: fin,
      texto: `Préstamos vencidos: ${e.prestamosVencidos}`,
      marca: '',
      tono: e.prestamosVencidos > 0 ? 'aviso' : 'ok',
    },
    {
      hora: fin,
      texto: `Mantenimientos pendientes: ${e.mantenimientosPendientes}`,
      marca: '',
      tono: e.mantenimientosPendientes > 0 ? 'aviso' : 'ok',
    },
    { hora: fin, texto: `Avisos nuevos: ${e.avisosCreados}`, marca: 'sin duplicar', tono: 'ok' },
    { hora: fin, texto: 'Revisión terminada', marca: 'ok', tono: 'ok' },
  );
  return lineas;
}

// El encabezado de la tarjeta de la última corrida: «Ejecución de hoy» o «Última ejecución, 6 nov».
export function titularDeEjecucion(e: Ejecucion, ahora: Date = new Date()): string {
  const hoy = hoyLocal(ahora) === hoyLocal(new Date(e.iniciadoEn));
  return hoy ? 'Ejecución de hoy' : `Última ejecución, ${diaDeEjecucion(e.iniciadoEn)}`;
}

export function urlEjecuciones(pagina: number): string {
  return pagina > 1 ? `/api/revision/ejecuciones?pagina=${pagina}` : '/api/revision/ejecuciones';
}
