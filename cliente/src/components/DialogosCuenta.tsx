import { useState } from 'react';
import { Alerta, Boton, Campo } from './Controles.tsx';
import { useEnvio } from './Dialogos.tsx';
import { Icono } from './Iconos.tsx';
import Modal from './Modal.tsx';
import SelectorRol from './SelectorRol.tsx';
import {
  cambiosDeCuenta,
  cuerpoDeCuentaNueva,
  LARGO_MAX_EMAIL,
  LARGO_MAX_NOMBRE,
  problemaDeCuentaNueva,
} from '../cuentas.ts';
import type { CambiosCuenta, Cuenta, DatosCuentaNueva } from '../cuentas.ts';
import { LARGO_PASSWORD } from '../useSesion.ts';
import type { Rol } from '../useSesion.ts';

// Nueva cuenta (boceto 27). La crea el administrador con una contraseña temporal que la persona
// debe cambiar en su primer inicio de sesión. `alEnviar` devuelve null si salió bien.
export function DialogoNuevaCuenta({
  alEnviar,
  alCerrar,
}: {
  alEnviar: (datos: DatosCuentaNueva) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState<Rol>('encargado');
  const [passwordTemporal, setPasswordTemporal] = useState('');
  const { error, enviando, enviar } = useEnvio(async () => {
    const datos = { nombre, email, rol, passwordTemporal };
    const problema = problemaDeCuentaNueva(datos);
    if (problema !== null) return problema;
    return alEnviar(cuerpoDeCuentaNueva(datos));
  });

  return (
    <Modal titulo="Nueva cuenta" alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <Campo
          etiqueta="Nombre completo"
          tipo="text"
          valor={nombre}
          alCambiar={setNombre}
          maxLength={LARGO_MAX_NOMBRE}
          autoComplete="off"
          requerido
        />
        <Campo
          etiqueta="Correo"
          tipo="email"
          valor={email}
          alCambiar={setEmail}
          maxLength={LARGO_MAX_EMAIL}
          autoComplete="off"
          requerido
        />
        <SelectorRol valor={rol} alCambiar={setRol} />
        <Campo
          etiqueta="Contraseña temporal"
          tipo="text"
          valor={passwordTemporal}
          alCambiar={setPasswordTemporal}
          maxLength={LARGO_PASSWORD.max}
          placeholder={`Mínimo ${LARGO_PASSWORD.min} caracteres`}
          autoComplete="off"
          ayuda="Debe cambiarla en su primer inicio de sesión."
          requerido
        />
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            <Icono nombre="check" tamano={17} />
            {enviando ? 'Creando…' : 'Crear cuenta'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}

// Editar una cuenta: su rol y si está activa. Una cuenta desactivada no puede entrar (se corta
// también su sesión abierta). El correo y el nombre no se editan aquí.
export function DialogoEditarCuenta({
  cuenta,
  alEnviar,
  alCerrar,
}: {
  cuenta: Cuenta;
  alEnviar: (cambios: CambiosCuenta) => Promise<string | null>;
  alCerrar: () => void;
}) {
  const [rol, setRol] = useState<Rol>(cuenta.rol);
  const [activo, setActivo] = useState(cuenta.activo);
  const { error, enviando, enviar } = useEnvio(async () => {
    const cambios = cambiosDeCuenta(cuenta, { rol, activo });
    if (cambios === null) return 'No cambiaste nada';
    return alEnviar(cambios);
  });

  return (
    <Modal titulo={`Editar a ${cuenta.nombre}`} alCerrar={alCerrar}>
      <form onSubmit={enviar} className="flex flex-col gap-4">
        <p className="m-0 text-rl-suave">{cuenta.email}</p>
        <SelectorRol valor={rol} alCambiar={setRol} />
        {rol === 'usuario' && cuenta.rol !== 'usuario' && (
          <p className="m-0 text-[13.5px] text-rl-suave">
            Al pasarla a Usuario se crea su persona con este nombre, para que pueda pedir equipos.
          </p>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14.5px] font-semibold">
          <input
            type="checkbox"
            checked={activo}
            onChange={(evento) => setActivo(evento.target.checked)}
            className="size-5 accent-acento"
          />
          Cuenta activa
        </label>
        {!activo && cuenta.activo && (
          <p className="m-0 text-[13.5px] text-rl-suave">
            Al guardar, esta persona no podrá entrar y se cierra su sesión abierta.
          </p>
        )}
        <Alerta mensaje={error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Boton variante="texto" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" disabled={enviando}>
            {enviando ? 'Guardando…' : 'Guardar cambios'}
          </Boton>
        </div>
      </form>
    </Modal>
  );
}
