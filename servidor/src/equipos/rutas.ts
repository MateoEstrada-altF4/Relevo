import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { autenticar, exigirPasswordVigente, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import {
  actualizarEquipo,
  buscarEquipo,
  crearEquipo,
  darDeBajaEquipo,
  eliminarEquipo,
  listarEquipos,
  listarTipos,
} from './datos.ts';
import {
  leerIdEquipo,
  MENSAJE_ORDEN_FECHAS,
  validarCambiosEquipo,
  validarEquipoNuevo,
  validarFiltros,
  validarMotivoBaja,
} from './validacion.ts';

const NO_EXISTE = { error: 'El equipo no existe' };
const DE_BAJA = { error: 'El equipo está de baja y ya no se puede cambiar' };
const MENSAJES_PROBLEMA = {
  tipo: 'El tipo de equipo no existe',
  numero: 'Ya hay un equipo de ese tipo con ese número',
  serie: 'Ya hay un equipo con ese número de serie',
  fechas: MENSAJE_ORDEN_FECHAS,
} as const;

function responderProblema(res: Response, problema: keyof typeof MENSAJES_PROBLEMA) {
  // Un dato inválido es 400; un valor que choca con otro equipo ya existente es 409.
  const estado = problema === 'numero' || problema === 'serie' ? 409 : 400;
  res.status(estado).json({ error: MENSAJES_PROBLEMA[problema] });
}

// Lee el :id de la URL una sola vez para todas las rutas que lo llevan. Si no es un id posible,
// ese equipo no existe (404). Va DESPUÉS de revisar el rol, para que quien no tiene permiso
// reciba 403 sin importar qué id escribió.
function conIdEquipo(req: Request, res: Response, next: NextFunction) {
  const id = leerIdEquipo(req.params.id as string);
  if (id === null) {
    res.status(404).json(NO_EXISTE);
    return;
  }
  res.locals.equipoId = id;
  next();
}

function idEquipo(res: Response): number {
  const id = res.locals.equipoId as number | undefined;
  if (id === undefined) throw new Error('idEquipo() se usó sin pasar antes por conIdEquipo');
  return id;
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
    const filtros = validarFiltros(req.query);
    if ('error' in filtros) {
      res.status(400).json({ error: filtros.error });
      return;
    }
    res.json({ equipos: await listarEquipos(bd, filtros.datos) });
  });

  router.get('/:id', consulta, conIdEquipo, async (_req, res) => {
    const equipo = await buscarEquipo(bd, idEquipo(res));
    if (!equipo) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ equipo });
  });

  router.post('/', cambio, async (req, res) => {
    const lectura = validarEquipoNuevo(req.body);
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

  router.patch('/:id', cambio, conIdEquipo, async (req, res) => {
    const lectura = validarCambiosEquipo(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await actualizarEquipo(bd, idEquipo(res), lectura.datos);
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
  router.delete('/:id', cambio, conIdEquipo, async (_req, res) => {
    const resultado = await eliminarEquipo(bd, idEquipo(res), usuarioActual(res).id);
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

  router.post('/:id/baja', cambio, conIdEquipo, async (req, res) => {
    const motivo = validarMotivoBaja(req.body);
    if ('error' in motivo) {
      res.status(400).json({ error: motivo.error });
      return;
    }
    const resultado = await darDeBajaEquipo(bd, idEquipo(res), usuarioActual(res).id, motivo.datos);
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
