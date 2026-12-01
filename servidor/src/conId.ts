import type { RequestHandler, Response } from 'express';
import { leerId } from './validacion.ts';

// Lee el :id de la URL una sola vez para todas las rutas que lo llevan. Si no es un id posible,
// ese registro no existe (404 con el mensaje dado). Va DESPUÉS de revisar el rol, para que
// quien no tiene permiso reciba 403 sin importar qué id escribió.
export function conId(noExiste: { error: string }): RequestHandler {
  return (req, res, next) => {
    const id = leerId(req.params.id as string);
    if (id === null) {
      res.status(404).json(noExiste);
      return;
    }
    res.locals.id = id;
    next();
  };
}

// El id que dejó conId. Si una ruta lo pide sin pasar por conId, es un error de programación.
export function idDe(res: Response): number {
  const id = res.locals.id as number | undefined;
  if (id === undefined) throw new Error('idDe() se usó en una ruta sin conId');
  return id;
}
