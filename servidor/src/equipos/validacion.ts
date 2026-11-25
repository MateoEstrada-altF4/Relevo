import type { CambiosEquipo, DatosEquipoNuevo } from './datos.ts';

// Lo que cabe en las columnas de la base (ver el esquema): se revisa ANTES de consultar.
const MAX_ENTERO = 2_147_483_647;
const LARGO_MAX_TIPO = 30;
const LARGO_MAX_SERIE = 50;
const MAX_FRECUENCIA_MESES = 1200; // 100 años: cualquier valor mayor es casi seguro un error

export type Lectura<T> = { datos: T } | { error: string };

function esEnteroPositivo(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 && valor <= MAX_ENTERO;
}

// "AAAA-MM-DD" y que exista de verdad: el 2026-02-30 se rechaza.
function esFecha(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

// Lee los campos opcionales que comparten crear y editar. Un campo ausente se omite;
// un campo con null (donde se permite) significa "dejarlo vacío".
function leerCampos(cuerpo: Record<string, unknown>): Lectura<CambiosEquipo> {
  const cambios: CambiosEquipo = {};

  if (cuerpo.tipo !== undefined) {
    if (
      typeof cuerpo.tipo !== 'string' ||
      cuerpo.tipo.trim() === '' ||
      cuerpo.tipo.length > LARGO_MAX_TIPO
    ) {
      return { error: 'El tipo de equipo no es válido' };
    }
    cambios.tipo = cuerpo.tipo.trim();
  }

  if (cuerpo.numero !== undefined) {
    if (!esEnteroPositivo(cuerpo.numero)) {
      return { error: 'El número debe ser un entero mayor que 0' };
    }
    cambios.numero = cuerpo.numero;
  }

  if (cuerpo.numeroSerie !== undefined) {
    const serie = cuerpo.numeroSerie;
    if (serie === null) {
      cambios.numeroSerie = null;
    } else if (
      typeof serie === 'string' &&
      serie.trim() !== '' &&
      serie.trim().length <= LARGO_MAX_SERIE
    ) {
      cambios.numeroSerie = serie.trim();
    } else {
      return { error: `El número de serie debe tener entre 1 y ${LARGO_MAX_SERIE} caracteres` };
    }
  }

  if (cuerpo.frecuenciaMantenimientoMeses !== undefined) {
    const meses = cuerpo.frecuenciaMantenimientoMeses;
    if (meses === null) {
      cambios.frecuenciaMantenimientoMeses = null;
    } else if (esEnteroPositivo(meses) && meses <= MAX_FRECUENCIA_MESES) {
      cambios.frecuenciaMantenimientoMeses = meses;
    } else {
      return {
        error: `La frecuencia de mantenimiento debe ser de 1 a ${MAX_FRECUENCIA_MESES} meses`,
      };
    }
  }

  for (const campo of ['ultimoMantenimiento', 'proximoMantenimiento'] as const) {
    const valor = cuerpo[campo];
    if (valor === undefined) continue;
    if (valor === null || esFecha(valor)) {
      cambios[campo] = valor;
    } else {
      return { error: 'Las fechas de mantenimiento deben ser AAAA-MM-DD' };
    }
  }

  const { ultimoMantenimiento: ultimo, proximoMantenimiento: proximo } = cambios;
  if (ultimo && proximo && proximo <= ultimo) {
    return { error: 'El próximo mantenimiento debe ser posterior al último' };
  }

  return { datos: cambios };
}

function comoObjeto(cuerpo: unknown): Record<string, unknown> {
  return typeof cuerpo === 'object' && cuerpo !== null && !Array.isArray(cuerpo)
    ? (cuerpo as Record<string, unknown>)
    : {};
}

export function leerEquipoNuevo(cuerpo: unknown): Lectura<DatosEquipoNuevo> {
  const objeto = comoObjeto(cuerpo);
  if (objeto.tipo === undefined) return { error: 'El tipo de equipo es obligatorio' };
  const lectura = leerCampos(objeto);
  if ('error' in lectura) return lectura;
  // El tipo es obligatorio y ya se comprobó arriba.
  return { datos: { ...lectura.datos, tipo: lectura.datos.tipo as string } };
}

export function leerCambios(cuerpo: unknown): Lectura<CambiosEquipo> {
  const lectura = leerCampos(comoObjeto(cuerpo));
  if ('error' in lectura) return lectura;
  if (Object.keys(lectura.datos).length === 0) return { error: 'No hay nada que cambiar' };
  return lectura;
}

// El motivo de una baja es obligatorio y no puede ser solo espacios (lo exige también la base).
export function leerMotivo(cuerpo: unknown): string | null {
  const { motivo } = comoObjeto(cuerpo);
  if (typeof motivo !== 'string') return null;
  const limpio = motivo.trim();
  return limpio === '' || limpio.length > 500 ? null : limpio;
}
