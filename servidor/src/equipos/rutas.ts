import { Router } from 'express';
import type { Response } from 'express';
import { exigirCuentaLista, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { conId, idDe } from '../conId.ts';
import { listarPrestamosDeEquipo } from '../prestamos/datos.ts';
import { listarEquiposDisponibles } from '../solicitudes/lecturaUsuario.ts';
import {
  actualizarEquipo,
  buscarEquipo,
  crearEquipo,
  darDeBajaEquipo,
  eliminarEquipo,
  enviarAMantenimiento,
  listarEquipos,
  listarMantenimientos,
  listarTipos,
  registrarMantenimiento,
} from './datos.ts';
import {
  MENSAJE_ORDEN_FECHAS,
  validarCambiosEquipo,
  validarEquipoNuevo,
  validarFiltros,
  validarMantenimiento,
  validarMotivoBaja,
} from './validacion.ts';

const NO_EXISTE = { error: 'El equipo no existe' };
const DE_BAJA = { error: 'El equipo está de baja y ya no se puede cambiar' };
const PRESTADO = {
  error: 'El equipo tiene un préstamo abierto. Registra la devolución primero',
};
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

const conIdEquipo = conId(NO_EXISTE);

// Inventario de equipos. Todas las rutas pasan por: autenticar (401), exigirPasswordVigente
// (403) y un rol. Consultar es del encargado y el administrador; cambiar el inventario
// (crear, editar, eliminar, dar de baja) es solo del administrador.
export function crearRutasEquipos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd));
  const consulta = exigirRol('encargado', 'administrador');
  const cambio = exigirRol('administrador');

  // Va antes de "/:id" para que "tipos" no se tome por un id.
  router.get('/tipos', consulta, async (_req, res) => {
    res.json({ tipos: await listarTipos(bd) });
  });

  // Los equipos que se pueden pedir: lectura para CUALQUIER cuenta con sesión (también el rol
  // usuario, que no entra al resto del inventario) y sin datos internos. Va antes de "/:id" para
  // que "disponibles" no se tome por un id.
  router.get('/disponibles', async (_req, res) => {
    res.json({ equipos: await listarEquiposDisponibles(bd) });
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
    const equipo = await buscarEquipo(bd, idDe(res));
    if (!equipo) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ equipo });
  });

  // Historial de mantenimientos del equipo, el más reciente primero. Lo consulta el encargado
  // (para decidir si mandar el equipo a servicio) y el administrador.
  router.get('/:id/mantenimientos', consulta, conIdEquipo, async (_req, res) => {
    const mantenimientos = await listarMantenimientos(bd, idDe(res));
    if (!mantenimientos) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ mantenimientos });
  });

  // Quién ha tenido el equipo, el más reciente primero (la ficha del equipo). Lo consulta el
  // encargado y el administrador, igual que el resto de la lectura del inventario.
  router.get('/:id/prestamos', consulta, conIdEquipo, async (_req, res) => {
    const prestamos = await listarPrestamosDeEquipo(bd, idDe(res));
    if (!prestamos) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ prestamos });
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
    const resultado = await actualizarEquipo(bd, idDe(res), lectura.datos);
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
    const resultado = await eliminarEquipo(bd, idDe(res), usuarioActual(res).id);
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
    const resultado = await darDeBajaEquipo(bd, idDe(res), usuarioActual(res).id, motivo.datos);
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

  // Mandar un equipo a mantenimiento es del día a día del encargado (igual que consultar), no un
  // cambio del inventario: lo pueden hacer el encargado y el administrador.
  router.post('/:id/mantenimiento/envio', consulta, conIdEquipo, async (_req, res) => {
    const resultado = await enviarAMantenimiento(bd, idDe(res));
    if ('equipo' in resultado) {
      res.json({ equipo: resultado.equipo });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'de-baja') {
      res.status(409).json(DE_BAJA);
    } else if (resultado.problema === 'prestado') {
      res.status(409).json(PRESTADO);
    } else {
      res.status(409).json({ error: 'El equipo ya está en mantenimiento' });
    }
  });

  // Anotar un mantenimiento ya hecho: lo pueden hacer el encargado y el administrador.
  router.post('/:id/mantenimiento', consulta, conIdEquipo, async (req, res) => {
    const lectura = validarMantenimiento(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await registrarMantenimiento(
      bd,
      idDe(res),
      usuarioActual(res).id,
      lectura.datos,
    );
    if ('equipo' in resultado) {
      res.status(201).json(resultado);
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'de-baja') {
      res.status(409).json(DE_BAJA);
    } else {
      res.status(409).json(PRESTADO);
    }
  });

  return router;
}
