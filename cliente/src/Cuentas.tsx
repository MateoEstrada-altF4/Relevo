import { useState } from 'react';
import { Boton, ErrorConReintento, Titulo } from './components/Controles.tsx';
import { DialogoEditarCuenta, DialogoNuevaCuenta } from './components/DialogosCuenta.tsx';
import { Icono } from './components/Iconos.tsx';
import { Celda, Tabla } from './components/Tabla.tsx';
import { textoUltimoAcceso } from './cuentas.ts';
import type { Cuenta } from './cuentas.ts';
import { useCuentas } from './useCuentas.ts';
import { NOMBRE_ROL } from './useSesion.ts';
import type { Rol, UsuarioSesion } from './useSesion.ts';

const ESTILO_ROL: Record<Rol, string> = {
  administrador: 'bg-rl-celeste text-rl-teal',
  encargado: 'bg-[#d9d2f2] text-rl-tinta',
  usuario: 'bg-rl-verde text-rl-tinta',
};

type Dialogo = { tipo: 'nueva' } | { tipo: 'editar'; cuenta: Cuenta };

// Cuentas del administrador (boceto 26): quién entra a Relevo y con qué rol. Crear una cuenta y
// cambiar el rol o desactivar una existente. La propia cuenta no se edita («Tú»): un
// administrador no puede quitarse el rol ni desactivarse. El servidor aplica la misma regla.
export default function Cuentas({ usuario }: { usuario: UsuarioSesion }) {
  const { carga, recargar, crear, cambiar } = useCuentas();
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [creada, setCreada] = useState<string | null>(null);

  async function conCierre(accion: () => Promise<string | null>): Promise<string | null> {
    const resultado = await accion();
    if (resultado === null) setDialogo(null);
    return resultado;
  }

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Titulo>Cuentas</Titulo>
          <p className="m-0 max-w-[62ch] text-rl-suave">Quién entra a Relevo y con qué rol.</p>
        </div>
        {carga.estado === 'listo' && (
          <Boton onClick={() => setDialogo({ tipo: 'nueva' })}>
            <Icono nombre="mas" tamano={17} />
            Nueva cuenta
          </Boton>
        )}
      </header>

      {creada !== null && (
        <p
          role="status"
          className="m-0 rounded-lg border border-rl-linea bg-rl-verde px-3 py-2.5 text-sm"
        >
          Cuenta creada para {creada}. Entrégale la contraseña temporal: la cambiará al entrar.
        </p>
      )}

      {carga.estado === 'cargando' && <p className="m-0 text-rl-suave">Cargando las cuentas…</p>}
      {carga.estado === 'error' && (
        <ErrorConReintento mensaje={carga.mensaje} reintentar={recargar} />
      )}

      {carga.estado === 'listo' && (
        <Tabla
          columnas={['Persona', 'Correo', 'Rol', 'Último acceso', 'Estado', '']}
          densidad="amplia"
          anchoMinimo="min-w-[820px]"
        >
          {carga.datos.map((cuenta) => (
            <tr key={cuenta.id} className="border-b border-rl-linea last:border-b-0">
              <Celda>
                <strong>{cuenta.nombre}</strong>
              </Celda>
              <Celda className="text-sm">{cuenta.email}</Celda>
              <Celda>
                <span
                  className={`inline-flex rounded-full px-2.5 py-1 text-[12.5px] leading-tight font-semibold ${ESTILO_ROL[cuenta.rol]}`}
                >
                  {NOMBRE_ROL[cuenta.rol]}
                </span>
              </Celda>
              <Celda className="text-sm whitespace-nowrap">
                {textoUltimoAcceso(cuenta.ultimoAcceso)}
              </Celda>
              <Celda>
                {cuenta.activo ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rl-verde px-2.5 py-1 text-[12.5px] leading-tight font-semibold">
                    <span aria-hidden="true" className="text-[10px]">
                      ●
                    </span>
                    Activa
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#8d8ba0] bg-rl-fondo px-2.5 py-1 text-[12.5px] leading-tight font-semibold text-rl-suave">
                    <span aria-hidden="true" className="text-[10px]">
                      –
                    </span>
                    Desactivada
                  </span>
                )}
                {cuenta.debeCambiarPassword && (
                  <span className="ml-2 text-[12.5px] text-rl-suave">Contraseña temporal</span>
                )}
              </Celda>
              <Celda className="text-right">
                {cuenta.id === usuario.id ? (
                  <strong className="text-acento">Tú</strong>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDialogo({ tipo: 'editar', cuenta })}
                    aria-label={`Editar a ${cuenta.nombre}`}
                    className="min-h-11 px-2 font-semibold text-acento hover:underline"
                  >
                    Editar
                  </button>
                )}
              </Celda>
            </tr>
          ))}
        </Tabla>
      )}

      {dialogo?.tipo === 'nueva' && (
        <DialogoNuevaCuenta
          alCerrar={() => setDialogo(null)}
          alEnviar={(datos) =>
            conCierre(async () => {
              const resultado = await crear(datos);
              if (resultado === null) setCreada(datos.nombre);
              return resultado;
            })
          }
        />
      )}
      {dialogo?.tipo === 'editar' && (
        <DialogoEditarCuenta
          key={`${dialogo.cuenta.id}-${dialogo.cuenta.rol}-${dialogo.cuenta.activo}`}
          cuenta={dialogo.cuenta}
          alCerrar={() => setDialogo(null)}
          alEnviar={(cambios) => {
            setCreada(null);
            return conCierre(() => cambiar(dialogo.cuenta.id, cambios));
          }}
        />
      )}
    </>
  );
}
