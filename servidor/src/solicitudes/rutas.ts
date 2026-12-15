import { Router } from 'express';
import type { Response } from 'express';
import { exigirCuentaLista, exigirRol, usuarioActual } from '../auth/middleware.ts';
import type { ConsultaBd } from '../bd.ts';
import { conId, idDe } from '../conId.ts';
import { fechaLegible } from '../prestamos/modelo.ts';
import { aprobarSolicitud, crearSolicitud, listarSolicitudes, rechazarSolicitud } from './datos.ts';
import type { ProblemaRespuesta, ResultadoCreacion } from './datos.ts';
import { listarMisAvisos, listarMisPrestamos } from './lecturaUsuario.ts';
import {
  validarAprobacion,
  validarConsulta,
  validarPagina,
  validarRechazo,
  validarSolicitudNueva,
} from './validacion.ts';

const NO_EXISTE = { error: 'La solicitud no existe' };

// La fecha de hoy en UTC ("AAAA-MM-DD"), como en las rutas de préstamos.
function hoyUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

const conIdSolicitud = conId(NO_EXISTE);

// El código es lo que lee el cliente (para decidir qué mostrar); el mensaje puede cambiar.
function responderCreacion(
  res: Response,
  resultado: Exclude<ResultadoCreacion, { solicitud: unknown }>,
) {
  switch (resultado.problema) {
    case 'sin-persona':
      res.status(409).json({
        error: 'Tu cuenta aún no está ligada a una persona. Pídele al administrador que la revise',
        codigo: 'SIN_PERSONA',
      });
      break;
    case 'equipo-no-existe':
      res.status(400).json({ error: 'El equipo no existe', codigo: 'EQUIPO_NO_EXISTE' });
      break;
    case 'equipo-no-disponible':
      res
        .status(409)
        .json({ error: 'El equipo ya no está disponible', codigo: 'EQUIPO_NO_DISPONIBLE' });
      break;
    case 'prestamo-no-existe':
      res.status(404).json({ error: 'El préstamo no existe', codigo: 'PRESTAMO_NO_EXISTE' });
      break;
    case 'prestamo-devuelto':
      res.status(409).json({ error: 'El préstamo ya se devolvió', codigo: 'PRESTAMO_DEVUELTO' });
      break;
    case 'fecha-no-posterior':
      res.status(400).json({
        error: `La fecha nueva debe ser posterior al vencimiento actual (${fechaLegible(resultado.vencimiento)})`,
      });
      break;
    case 'duplicada':
      res.status(409).json({
        error: 'Ya tienes una solicitud igual en revisión',
        codigo: 'SOLICITUD_DUPLICADA',
      });
      break;
    case 'fechas':
      res.status(400).json({ error: 'La fecha final debe ser posterior a la inicial' });
      break;
  }
}

// Por qué no se pudo responder una solicitud. Todos son 409 salvo que no exista: la solicitud
// sigue como estaba, y quien responde ve el motivo en pantalla.
const MENSAJES_RESPUESTA: Record<Exclude<ProblemaRespuesta, 'no-existe'>, string> = {
  'ya-respondida': 'La solicitud ya fue respondida',
  'equipo-no-disponible': 'El equipo ya no está disponible: no se puede aprobar',
  'fechas-vencidas': 'La fecha final pedida ya pasó: no se puede aprobar',
  'devuelto-despues': 'El equipo se devolvió después de la fecha de salida: no se puede aprobar',
  'prestamo-devuelto': 'El préstamo ya se devolvió: no se puede alargar',
  'fecha-no-posterior':
    'La fecha pedida ya no es posterior al vencimiento actual del préstamo: no se puede aprobar',
  cambio: 'La solicitud cambió mientras se respondía: inténtalo de nuevo',
};

function responderProblema(res: Response, problema: ProblemaRespuesta) {
  if (problema === 'no-existe') {
    res.status(404).json(NO_EXISTE);
    return;
  }
  res.status(409).json({ error: MENSAJES_RESPUESTA[problema], codigo: codigoDeProblema(problema) });
}

const codigoDeProblema = (problema: ProblemaRespuesta) =>
  problema.toUpperCase().replaceAll('-', '_');

// Solicitudes. Todas las rutas pasan por: autenticar (401), exigirPasswordVigente (403) y el rol.
// Pedir es del usuario; responder (aprobar y rechazar) es del encargado y el administrador; la lista
// es de los tres, pero cada rol ve lo suyo: el usuario solo sus solicitudes.
export function crearRutasSolicitudes({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd));
  const pide = exigirRol('usuario');
  const responde = exigirRol('encargado', 'administrador');

  router.get('/', async (req, res) => {
    const lectura = validarConsulta(req.query);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const usuario = usuarioActual(res);
    // El usuario ve solo las suyas: el límite va en la consulta, no depende de lo que mande.
    res.json(
      await listarSolicitudes(bd, lectura.datos, usuario.rol === 'usuario' ? usuario.id : null),
    );
  });

  router.post('/', pide, async (req, res) => {
    const lectura = validarSolicitudNueva(req.body, hoyUtc());
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await crearSolicitud(bd, usuarioActual(res).id, lectura.datos);
    if ('solicitud' in resultado) {
      res.status(201).json({ solicitud: resultado.solicitud });
    } else {
      responderCreacion(res, resultado);
    }
  });

  router.post('/:id/aprobar', responde, conIdSolicitud, async (req, res) => {
    const lectura = validarAprobacion(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await aprobarSolicitud(
      bd,
      idDe(res),
      lectura.datos.respuesta,
      usuarioActual(res).id,
      hoyUtc(),
    );
    if ('solicitud' in resultado) {
      res.json({ solicitud: resultado.solicitud, prestamoId: resultado.prestamoCreadoId });
    } else {
      responderProblema(res, resultado.problema);
    }
  });

  router.post('/:id/rechazar', responde, conIdSolicitud, async (req, res) => {
    const lectura = validarRechazo(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const resultado = await rechazarSolicitud(
      bd,
      idDe(res),
      lectura.datos.respuesta,
      usuarioActual(res).id,
    );
    if ('solicitud' in resultado) {
      res.json({ solicitud: resultado.solicitud });
    } else {
      responderProblema(res, resultado.problema);
    }
  });

  return router;
}

// GET /api/mis-prestamos: los préstamos de la persona de la cuenta. Solo el rol usuario.
export function crearRutasMisPrestamos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd), exigirRol('usuario'));
  router.get('/', async (req, res) => {
    const lectura = validarPagina(req.query);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    res.json(await listarMisPrestamos(bd, usuarioActual(res).id, lectura.datos.pagina));
  });
  return router;
}

// GET /api/mis-avisos: los avisos de préstamo vencido de la persona de la cuenta. Solo el rol usuario.
export function crearRutasMisAvisos({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd), exigirRol('usuario'));
  router.get('/', async (_req, res) => {
    const avisos = await listarMisAvisos(bd, usuarioActual(res).id);
    res.json({ avisos, total: avisos.length });
  });
  return router;
}
