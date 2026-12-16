import { Router } from 'express';
import type { ConsultaBd } from '../bd.ts';
import { hashearPassword } from './contrasenas.ts';
import { exigirCuentaLista, exigirRol, usuarioActual } from './middleware.ts';
import { conId, idDe } from '../conId.ts';
import { cambiarCuenta, crearUsuario, listarCuentas } from './usuarios.ts';
import { validarCambioCuenta, validarNuevoUsuario } from './validacion.ts';

const NO_EXISTE = { error: 'La cuenta no existe' };
const PERSONA_CON_CUENTA = {
  error: 'Ya hay una persona con ese nombre ligada a otra cuenta',
};

const conIdCuenta = conId(NO_EXISTE);

// Rutas de gestión de cuentas. Todas pasan por la misma cadena de middlewares, en este orden:
// 1) autenticar: ¿quién eres? (401)  2) exigirPasswordVigente: ¿ya cambiaste la temporal? (403)
// 3) exigirRol: ¿tu rol alcanza? (403). La lógica de la ruta solo corre si las tres pasan.
export function crearRutasUsuarios({ bd }: { bd: ConsultaBd }): Router {
  const router = Router();
  router.use(exigirCuentaLista(bd), exigirRol('administrador'));

  // Todas las cuentas, para la pantalla de Cuentas. Nunca lleva el hash de la contraseña.
  router.get('/', async (_req, res) => {
    res.json({ usuarios: await listarCuentas(bd) });
  });

  // Registro de una cuenta nueva. La crea el administrador con una contraseña temporal;
  // quien la recibe debe cambiarla al entrar por primera vez.
  router.post('/', async (req, res) => {
    const lectura = validarNuevoUsuario(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }

    const { nombre, email, rol, passwordTemporal } = lectura.datos;
    const usuario = await crearUsuario(bd, {
      nombre,
      email,
      rol,
      passwordHash: await hashearPassword(passwordTemporal),
      creadoPor: usuarioActual(res).id,
    });
    if (usuario === null) {
      res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
      return;
    }
    if (usuario === 'persona-con-cuenta') {
      res.status(409).json(PERSONA_CON_CUENTA);
      return;
    }
    res.status(201).json({ usuario, debeCambiarPassword: true });
  });

  // Cambiar el rol de una cuenta o activarla / desactivarla. Un administrador no puede quitarse
  // su propio rol ni desactivarse (se quedaría fuera sin querer), y el sistema nunca se queda sin
  // un administrador activo (lo comprueba la misma sentencia que hace el cambio).
  router.patch('/:id', conIdCuenta, async (req, res) => {
    const lectura = validarCambioCuenta(req.body);
    if ('error' in lectura) {
      res.status(400).json({ error: lectura.error });
      return;
    }
    const { rol, activo } = lectura.datos;
    const yo = usuarioActual(res);
    if (idDe(res) === yo.id && ((rol !== undefined && rol !== yo.rol) || activo === false)) {
      res.status(409).json({
        error: 'No puedes quitarte tu propio rol ni desactivar tu propia cuenta',
      });
      return;
    }

    const resultado = await cambiarCuenta(bd, idDe(res), lectura.datos, yo.id);
    if ('cuenta' in resultado) {
      res.json({ usuario: resultado.cuenta });
    } else if (resultado.problema === 'no-existe') {
      res.status(404).json(NO_EXISTE);
    } else if (resultado.problema === 'ultimo-administrador') {
      res.status(409).json({
        error: 'Tiene que quedar al menos un administrador activo',
      });
    } else {
      res.status(409).json(PERSONA_CON_CUENTA);
    }
  });

  return router;
}
