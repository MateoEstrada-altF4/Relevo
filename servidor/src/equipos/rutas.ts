import { Router } from 'express';
import type { Response } from 'express';
import { autenticar, exigirPasswordVigente, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import {
  actualizarEquipo,
  buscarEquipo,
  crearEquipo,
  darDeBajaEquipo,
  eliminarEquipo,
  ESTADOS_EQUIPO,
  listarEquipos,
  listarTipos,
} from './datos.ts';
import type { EstadoEquipo } from './datos.ts';
import { leerCambios, leerEquipoNuevo, leerMotivo } from './validacion.ts';

const MAX_ID = 2_147_483_647;

const NO_EXISTE = { error: 'El equipo no existe' };
const DE_BAJA = { error: 'El equipo está de baja y ya no se puede cambiar' };
const MENSAJES_PROBLEMA = {
  tipo: 'El tipo de equipo no existe',
  numero: 'Ya hay un equipo de ese tipo con ese número',
  serie: 'Ya hay un equipo con ese número de serie',
  fechas: 'El próximo mantenimiento debe ser posterior al último',
} as const;

// El id de la URL debe ser un entero que quepa en la columna; si no, ese equipo no existe.
function leerId(texto: string): number | null {
  if (!/^\d+$/.test(texto)) return null;
  const id = Number(texto);
  return id > 0 && id <= MAX_ID ? id : null;
}

function responderProblema(res: Response, problema: keyof typeof MENSAJES_PROBLEMA) {
  // Un dato inválido es 400; un valor que choca con otro equipo ya existente es 409.
  const estado = problema === 'numero' || problema === 'serie' ? 409 : 400;
  res.status(estado).json({ error: MENSAJES_PROBLEMA[problema] });
}

// Inventario de equipos. Todas las rutas pasan por: autenticar (401), exigirPasswordVigente
// (403) y un rol. Consultar es del encargado y el administrador; cambiar el inventario
// (crear, editar, eliminar, dar de baja) es solo del administrador.
export function crearRutasEquipos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(autenticar(bd), exigirPasswordVigente);
  const consulta = exigirRol('encargado', 'administrador');
  const cambio = exigirRol('administrador');

  // Va antes de "/:id" para que "tipos" no se tome por un id.
  router.get('/tipos', consulta, async (_req, res) => {
    res.json({ tipos: await listarTipos(bd) });
  });

  router.get('/', consulta, async (req, res) => {
    const { tipo, estado } = req.query;
    if (tipo !== undefined && typeof tipo !== 'string') {
      res.status(400).json({ error: 'El filtro de tipo no es válido' });
      return;
    }
    if (estado !== undefined && !ESTADOS_EQUIPO.includes(estado as EstadoEquipo)) {
      res.status(400).json({ error: `El estado debe ser uno de: ${ESTADOS_EQUIPO.join(', ')}` });
      return;
    }
    res.json({
      equipos: await listarEquipos(bd, { tipo, estado: estado as EstadoEquipo | undefined }),
    });
  });

  router.get('/:id', consulta, async (req, res) => {
    const id = leerId(req.params.id as string);
    const equipo = id === null ? null : await buscarEquipo(bd, id);
    if (!equipo) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ equipo });
  });

  router.post('/', cambio, async (req, res) => {
    const lectura = leerEquipoNuevo(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await crearEquipo(bd, lectura.datos);
    if ('problema' in resultado) {
      responderProblema(res, resultado.problema);
      return;
    }
    res.status(201).json({ equipo: resultado.equipo });
  });

  router.patch('/:id', cambio, async (req, res) => {
    const id = leerId(req.params.id as string);
    if (id === null) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    const lectura = leerCambios(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await actualizarEquipo(bd, id, lectura.datos);
    if ('equipo' in resultado) {
      res.json({ equipo: resultado.equipo });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'de-baja') {
      res.status(409).json(DE_BAJA);
    } else {
      responderProblema(res, resultado.problema);
    }
  });

  // Solo se elimina un equipo sin historial (nunca prestado ni con mantenimientos).
  // Con historial se da de baja, para conservar sus registros.
  router.delete('/:id', cambio, async (req, res) => {
    const id = leerId(req.params.id as string);
    const resultado =
      id === null ? 'no-existe' : await eliminarEquipo(bd, id, usuarioActual(res).id);
    if (resultado === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado === 'con-historial') {
      res.status(409).json({
        error: 'El equipo tiene historial y no se puede eliminar. Dalo de baja para conservarlo',
      });
    } else {
      res.status(204).end();
    }
  });

  router.post('/:id/baja', cambio, async (req, res) => {
    const id = leerId(req.params.id as string);
    if (id === null) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    const motivo = leerMotivo(req.body);
    if (motivo === null) {
      res
        .status(400)
        .json({ error: 'El motivo de la baja es obligatorio (máximo 500 caracteres)' });
      return;
    }
    const resultado = await darDeBajaEquipo(bd, id, usuarioActual(res).id, motivo);
    if ('equipo' in resultado) {
      res.json({ equipo: resultado.equipo });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'de-baja') {
      res.status(409).json({ error: 'El equipo ya está de baja' });
    } else {
      res.status(409).json({
        error: 'El equipo tiene un préstamo abierto. Registra la devolución antes de darlo de baja',
      });
    }
  });

  return router;
}
