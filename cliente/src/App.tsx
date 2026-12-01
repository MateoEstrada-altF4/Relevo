import { useEffect } from 'react';
import type { ReactNode } from 'react';
import BarraDeSesion from './components/BarraDeSesion.tsx';
import CambiarPassword from './CambiarPassword.tsx';
import { Centrado } from './components/formulario.tsx';
import PanelEstado from './components/PanelEstado.tsx';
import Equipos from './Equipos.tsx';
import Inventario from './Inventario.tsx';
import Login from './Login.tsx';
import Shell from './components/Shell.tsx';
import { pantallaPara } from './pantalla.ts';
import { useSesion } from './useSesion.ts';
import type { Rol, Sesion } from './useSesion.ts';

// Sin sesión la pantalla es neutra; con sesión toma el color de su rol (ver App.css):
// administrador azul, encargado celeste y usuario verde.
function temaDe(sesion: Sesion): 'neutro' | Rol {
  return sesion.estado === 'activa' ? sesion.usuario.rol : 'neutro';
}

// Qué pantalla se ve lo decide pantallaPara (pantalla.ts); aquí solo se dibuja cada una.
// Equipos e inventario van en la estructura con barra lateral del boceto; las demás, bajo
// la cabecera de Relevo.
export default function App() {
  const { sesion, iniciarSesion, cerrarSesion, cambiarPassword } = useSesion();

  // El tema va en <html> (no en <main>) para que también pinte el fondo de toda la ventana.
  const tema = temaDe(sesion);
  useEffect(() => {
    document.documentElement.dataset.tema = tema;
  }, [tema]);

  const actual = pantallaPara(sesion);
  let pantalla: ReactNode;
  switch (actual.nombre) {
    case 'equipos':
      return (
        <Shell usuario={actual.usuario} seccion="Equipos" cerrarSesion={cerrarSesion}>
          <Equipos />
        </Shell>
      );
    case 'inventario':
      return (
        <Shell usuario={actual.usuario} seccion="Inventario" cerrarSesion={cerrarSesion}>
          <Inventario />
        </Shell>
      );
    case 'cargando':
      pantalla = <p className="mt-8 text-tema-700">Comprobando la sesión…</p>;
      break;
    case 'login':
      pantalla = (
        <Centrado>
          <Login alEnviar={iniciarSesion} vencida={actual.vencida} />
        </Centrado>
      );
      break;
    case 'cambiar-password':
      pantalla = (
        <Centrado>
          <CambiarPassword
            nombre={actual.usuario.nombre}
            alEnviar={cambiarPassword}
            cerrarSesion={cerrarSesion}
          />
        </Centrado>
      );
      break;
    case 'estado':
      pantalla = (
        <>
          <BarraDeSesion usuario={actual.usuario} cerrarSesion={cerrarSesion} />
          <PanelEstado />
        </>
      );
      break;
    default: {
      // Si se agrega una pantalla a Pantalla y se olvida dibujarla aquí, "actual" ya no es
      // never y TypeScript marca el error al compilar, en vez de mostrar una página vacía.
      const sinDibujar: never = actual;
      throw new Error(`Pantalla sin dibujar: ${JSON.stringify(sinDibujar)}`);
    }
  }

  return (
    <main className="flex min-h-dvh w-full flex-col px-[clamp(16px,3vw,40px)] pb-8">
      <header className="mt-4 overflow-hidden rounded-3xl bg-gradient-to-br from-tema-900 via-tema-600 to-tema-400 text-white shadow-lg shadow-tema-500/25 transition-colors sm:mt-6">
        <h1 className="px-6 pt-8 text-4xl font-bold tracking-tight sm:px-10 sm:pt-12 sm:text-5xl">
          Relevo
        </h1>
        <p className="px-6 pt-1 pb-8 text-tema-100 sm:px-10 sm:pb-10 sm:text-lg">
          Control de préstamos de equipo
        </p>
      </header>
      {pantalla}
    </main>
  );
}
