import { Router } from 'express';
import { exigirCuentaLista, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { guardarConfiguracion, leerConfiguracion, listarEjecuciones } from './datos.ts';
import { validarConfiguracion, validarConsultaEjecuciones } from './validacion.ts';

// La revisión diaria desde la pantalla del administrador. Todo es solo del administrador (el
// encargado y el usuario reciben 403): programar cuándo corre y ver cómo le ha ido. Ejecutarla a
// mano sigue siendo POST /api/avisos/revision.

// GET /api/revision/ejecuciones: la bitácora de corridas, paginada.
export function crearRutasRevision({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd), exigirRol('administrador'));

  router.get('/ejecuciones', async (req, res) => {
    const lectura = validarConsultaEjecuciones(req.query);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    res.json(await listarEjecuciones(bd, lectura.datos));
  });

  return router;
}

// GET y PUT /api/configuracion/revision: la hora y la zona horaria a las que corre.
export function crearRutasConfiguracion({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd), exigirRol('administrador'));

  router.get('/revision', async (_req, res) => {
    res.json({ configuracion: await leerConfiguracion(bd) });
  });

  router.put('/revision', async (req, res) => {
    const lectura = validarConfiguracion(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await guardarConfiguracion(bd, lectura.datos, usuarioActual(res).id);
    if ('problema' in resultado) {
      res.status(400).json({ error: 'La zona horaria no existe' });
      return;
    }
    res.json({ configuracion: resultado.configuracion });
  });

  return router;
}
