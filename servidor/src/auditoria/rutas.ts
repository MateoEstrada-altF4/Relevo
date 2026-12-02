import { Router } from 'express';
import { exigirCuentaLista, exigirRol } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { listarAuditoria } from './datos.ts';
import { validarConsulta } from './validacion.ts';

// El rastro de los cambios sensibles (bajas, eliminaciones, correcciones y cuentas nuevas). Solo
// se LEE aquí: las filas las escriben las propias acciones, en su misma sentencia. Es del
// administrador; el encargado y el usuario reciben 403.
export function crearRutasAuditoria({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd));
  router.use(exigirRol('administrador'));

  router.get('/', async (req, res) => {
    const lectura = validarConsulta(req.query);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    res.json(await listarAuditoria(bd, lectura.datos));
  });

  return router;
}
