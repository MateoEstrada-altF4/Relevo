import { Router } from 'express';
import { exigirCuentaLista, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { conId, idDe } from '../conId.ts';
import {
  buscarPrestamo,
  corregirPrestamo,
  devolverPrestamo,
  eliminarPrestamo,
  listarPersonas,
  listarPrestamos,
  registrarPrestamo,
} from './datos.ts';
import { fechaLegible } from './modelo.ts';
import {
  MENSAJE_ORDEN_FECHAS,
  validarConsulta,
  validarCorreccion,
  validarDevolucion,
  validarEliminacion,
  validarPrestamoNuevo,
} from './validacion.ts';

const NO_EXISTE = { error: 'El préstamo no existe' };

// La fecha de hoy en UTC ("AAAA-MM-DD"). La validación le da un día de margen a cada lado,
// porque quien registra puede estar en otra zona horaria.
function hoyUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

const conIdPrestamo = conId(NO_EXISTE);

// Los préstamos y las sugerencias de personas: el encargado y el administrador; el usuario no.
function exigirAcceso(bd: ConsultaBd) {
  return [...exigirCuentaLista(bd), exigirRol('encargado', 'administrador')];
}

// Préstamos. Todas las rutas pasan por: autenticar (401), exigirPasswordVigente (403) y el rol:
// el encargado y el administrador registran, consultan, corrigen y eliminan; el usuario no entra.
export function crearRutasPrestamos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirAcceso(bd));

  // La lista, filtrada por estado, con búsqueda y por páginas (ver listarPrestamos).
  router.get('/', async (req, res) => {
    const lectura = validarConsulta(req.query, hoyUtc());
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    res.json(await listarPrestamos(bd, lectura.datos));
  });

  router.get('/:id', conIdPrestamo, async (_req, res) => {
    const prestamo = await buscarPrestamo(bd, idDe(res));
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
      // El código es lo que lee el cliente (para recargar su lista); el mensaje puede cambiar.
      res.status(400).json({ error: 'El equipo no existe', codigo: 'EQUIPO_NO_EXISTE' });
    } else if (resultado.problema === 'devuelto-despues') {
      res.status(409).json({
        error: `Este equipo se devolvió el ${fechaLegible(resultado.fecha)}: la salida no puede ser anterior`,
      });
    } else {
      // "conflicto" (quién se adelantó) solo va si el equipo tiene un préstamo abierto; si es
      // undefined, JSON lo omite y el cuerpo queda como siempre.
      res
        .status(409)
        .json({ error: 'El equipo ya no está disponible', conflicto: resultado.conflicto });
    }
  });

  // Corregir: la fecha prevista y/o la nota de un préstamo abierto (ver corregirPrestamo).
  router.patch('/:id', conIdPrestamo, async (req, res) => {
    const lectura = validarCorreccion(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await corregirPrestamo(bd, idDe(res), lectura.datos, usuarioActual(res).id);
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

  // Devolver: cierra un préstamo abierto y deja el equipo disponible (ver devolverPrestamo).
  router.post('/:id/devolucion', conIdPrestamo, async (req, res) => {
    const lectura = validarDevolucion(req.body, hoyUtc());
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await devolverPrestamo(bd, idDe(res), lectura.datos, usuarioActual(res).id);
    if ('prestamo' in resultado) {
      res.json({ prestamo: resultado.prestamo });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'devuelto') {
      res.status(409).json({ error: 'El préstamo ya se devolvió' });
    } else {
      res.status(400).json({ error: 'La devolución no puede ser anterior a la salida' });
    }
  });

  // Eliminar: solo un préstamo abierto que se registró por error, con motivo (ver eliminarPrestamo).
  router.delete('/:id', conIdPrestamo, async (req, res) => {
    const lectura = validarEliminacion(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await eliminarPrestamo(
      bd,
      idDe(res),
      lectura.datos.motivo,
      usuarioActual(res).id,
    );
    if (resultado === 'eliminado') {
      res.json({ eliminado: true });
    } else if (resultado === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else {
      res.status(409).json({ error: 'El préstamo ya se devolvió y no se puede eliminar' });
    }
  });

  return router;
}

// Nombres de quienes ya recibieron equipo, para sugerirlos en "Recibe". Mismos permisos.
export function crearRutasPersonas({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirAcceso(bd));
  router.get('/', async (_req, res) => {
    res.json({ personas: await listarPersonas(bd) });
  });
  return router;
}
