import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { autenticar, exigirPasswordVigente, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import {
  buscarPrestamo,
  corregirPrestamo,
  listarPersonas,
  listarPrestamos,
  registrarPrestamo,
} from './datos.ts';
import { fechaLegible } from './modelo.ts';
import {
  leerIdPrestamo,
  MENSAJE_ORDEN_FECHAS,
  validarCorreccion,
  validarPrestamoNuevo,
} from './validacion.ts';

const NO_EXISTE = { error: 'El préstamo no existe' };

// La fecha de hoy en UTC ("AAAA-MM-DD"). La validación le da un día de margen a cada lado,
// porque quien registra puede estar en otra zona horaria.
function hoyUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

// Lee el :id de la URL una sola vez. Si no es un id posible, ese préstamo no existe (404).
// Va DESPUÉS de revisar el rol, para que quien no tiene permiso reciba 403.
function conIdPrestamo(req: Request, res: Response, next: NextFunction) {
  const id = leerIdPrestamo(req.params.id as string);
  if (id === null) {
    res.status(404).json(NO_EXISTE);
    return;
  }
  res.locals.prestamoId = id;
  next();
}

function idPrestamo(res: Response): number {
  const id = res.locals.prestamoId as number | undefined;
  if (id === undefined) throw new Error('idPrestamo() se usó sin pasar antes por conIdPrestamo');
  return id;
}

// Préstamos. Todas las rutas pasan por: autenticar (401), exigirPasswordVigente (403) y el rol:
// el encargado y el administrador registran, consultan y corrigen; el usuario no entra.
export function crearRutasPrestamos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(autenticar(bd), exigirPasswordVigente, exigirRol('encargado', 'administrador'));

  router.get('/', async (_req, res) => {
    res.json({ prestamos: await listarPrestamos(bd) });
  });

  router.get('/:id', conIdPrestamo, async (_req, res) => {
    const prestamo = await buscarPrestamo(bd, idPrestamo(res));
    if (!prestamo) {
      res.status(404).json(NO_EXISTE);
      return;
    }
    res.json({ prestamo });
  });

  router.post('/', async (req, res) => {
    const lectura = validarPrestamoNuevo(req.body, hoyUtc());
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await registrarPrestamo(bd, lectura.datos, usuarioActual(res).id);
    if ('prestamo' in resultado) {
      res.status(201).json({ prestamo: resultado.prestamo });
    } else if (resultado.problema === 'no-existe') {
      // El dato inválido viene en el cuerpo (no en la URL): es 400, como un tipo inexistente.
      res.status(400).json({ error: 'El equipo no existe' });
    } else if (resultado.problema === 'devuelto-despues') {
      res.status(409).json({
        error: `Este equipo se devolvió el ${fechaLegible(resultado.fecha)}: la salida no puede ser anterior`,
      });
    } else {
      res.status(409).json({ error: 'El equipo ya no está disponible' });
    }
  });

  // Corregir: la fecha prevista y/o la nota de un préstamo abierto (ver corregirPrestamo).
  router.patch('/:id', conIdPrestamo, async (req, res) => {
    const lectura = validarCorreccion(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await corregirPrestamo(
      bd,
      idPrestamo(res),
      lectura.datos,
      usuarioActual(res).id,
    );
    if ('prestamo' in resultado) {
      res.json({ prestamo: resultado.prestamo });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'devuelto') {
      res.status(409).json({ error: 'El préstamo ya se devolvió y no se puede corregir' });
    } else {
      res.status(400).json({ error: MENSAJE_ORDEN_FECHAS });
    }
  });

  return router;
}

// Nombres de quienes ya recibieron equipo, para sugerirlos en "Recibe". Mismos permisos.
export function crearRutasPersonas({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(autenticar(bd), exigirPasswordVigente, exigirRol('encargado', 'administrador'));
  router.get('/', async (_req, res) => {
    res.json({ personas: await listarPersonas(bd) });
  });
  return router;
}
