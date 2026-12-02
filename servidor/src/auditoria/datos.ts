import type { ConsultaBd } from '../bd.ts';
import type { AccionAuditoria } from './modelo.ts';
import { TAMANO_PAGINA } from './modelo.ts';
import type { ConsultaAuditoria } from './validacion.ts';

// Un registro de la auditoría tal como lo ve el cliente: qué pasó, a qué registro, por qué, los
// datos mínimos que se guardaron, cuándo y quién lo hizo. `registroId` no tiene llave foránea: el
// registro pudo borrarse (por eso se audita), y `accion` dice a qué tabla se refiere.
export interface RegistroAuditoria {
  id: number;
  accion: AccionAuditoria;
  registroId: number;
  motivo: string | null;
  datos: Record<string, unknown>;
  creadoEn: Date;
  usuario: { id: number; nombre: string };
}

export interface PaginaAuditoria {
  registros: RegistroAuditoria[];
  total: number;
  pagina: number;
  paginas: number;
}

interface Fila {
  id: string | number;
  accion: AccionAuditoria;
  registro_id: number;
  motivo: string | null;
  datos: Record<string, unknown>;
  creado_en: Date;
  usuario_id: number;
  usuario_nombre: string;
}

// Una página de la auditoría, de lo más reciente a lo más antiguo (el id crece con cada fila, así
// que es también el orden en que ocurrieron). La tabla solo recibe inserciones: esto solo lee.
// Los valores van como parámetros; el `where` solo une fragmentos fijos. Una página que no existe
// devuelve la última.
export async function listarAuditoria(
  bd: ConsultaBd,
  consulta: ConsultaAuditoria,
): Promise<PaginaAuditoria> {
  const condiciones: string[] = [];
  const valores: unknown[] = [];
  if (consulta.accion !== undefined) {
    valores.push(consulta.accion);
    condiciones.push(`a.accion = $${valores.length}`);
  }
  if (consulta.registro !== undefined) {
    valores.push(consulta.registro);
    condiciones.push(`a.registro_id = $${valores.length}`);
  }
  const donde = condiciones.length > 0 ? `where ${condiciones.join(' and ')}` : '';

  const { rows: cuenta } = await bd.query<{ n: number }>(
    `select count(*)::int as n from auditoria a ${donde}`,
    valores,
  );
  const total = cuenta[0].n;
  const paginas = Math.max(1, Math.ceil(total / TAMANO_PAGINA));
  const pagina = Math.min(consulta.pagina, paginas);

  const { rows } = await bd.query<Fila>(
    `select a.id, a.accion, a.registro_id, a.motivo, a.datos, a.creado_en,
            u.id as usuario_id, u.nombre as usuario_nombre
       from auditoria a
       join usuario u on u.id = a.usuario_id
       ${donde}
      order by a.id desc
      limit ${TAMANO_PAGINA} offset ${(pagina - 1) * TAMANO_PAGINA}`,
    valores,
  );
  return {
    registros: rows.map((fila) => ({
      // El id es BIGINT y el driver lo entrega como texto; cabe de sobra en un número de JS.
      id: Number(fila.id),
      accion: fila.accion,
      registroId: fila.registro_id,
      motivo: fila.motivo,
      datos: fila.datos,
      creadoEn: fila.creado_en,
      usuario: { id: fila.usuario_id, nombre: fila.usuario_nombre },
    })),
    total,
    pagina,
    paginas,
  };
}
