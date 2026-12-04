import { Router } from 'express';
import { exigirCuentaLista, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { revisar } from '../revision/revisar.ts';
import { listarAvisos } from './datos.ts';

// Los avisos que deja la revisión diaria. Todas las rutas pasan por: autenticar (401),
// exigirPasswordVigente (403) y el rol. Verlos es del encargado y el administrador; ejecutar la
// revisión a mano es solo del administrador (el usuario no entra a ninguna).
export function crearRutasAvisos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd));

  // El texto del error de una revisión fallida solo lo recibe el administrador: el mensaje de la
  // base puede traer nombres de tablas o de restricciones. El encargado sabe que falló, nada más.
  router.get('/', exigirRol('encargado', 'administrador'), async (_req, res) => {
    const conErrorCompleto = usuarioActual(res).rol === 'administrador';
    res.json(await listarAvisos(bd, { conErrorCompleto }));
  });

  // Para ensayar o probar sin esperar a la hora de la revisión. Es seguro repetirla: los avisos
  // que ya existen no se duplican, y la respuesta dice cuántos se crearon de verdad.
  router.post('/revision', exigirRol('administrador'), async (_req, res) => {
    const { ejecucionId, prestamosVencidos, mantenimientosPendientes, avisosCreados } =
      await revisar(bd);
    res.json({
      ejecucion: { id: ejecucionId, prestamosVencidos, mantenimientosPendientes, avisosCreados },
    });
  });

  return router;
}
