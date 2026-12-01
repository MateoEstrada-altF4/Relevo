import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import BarraDeSesion from './components/BarraDeSesion.tsx';
import CambiarPassword from './CambiarPassword.tsx';
import { Centrado } from './components/formulario.tsx';
import PanelEstado from './components/PanelEstado.tsx';
import Equipos from './Equipos.tsx';
import Inventario from './Inventario.tsx';
import Login from './Login.tsx';
import { inicioDe, SECCIONES } from './navegacion.ts';
import Shell from './components/Shell.tsx';
import SeccionPrestamos from './SeccionPrestamos.tsx';
import { pantallaPara } from './pantalla.ts';
import { useSesion } from './useSesion.ts';
import type { Rol, Sesion, UsuarioSesion } from './useSesion.ts';

// Sin sesión la pantalla es neutra; con sesión toma el color de su rol (ver App.css):
// administrador azul, encargado celeste y usuario verde.
function temaDe(sesion: Sesion): 'neutro' | Rol {
  return sesion.estado === 'activa' ? sesion.usuario.rol : 'neutro';
}

// Qué dibuja cada sección de la barra lateral. Una sección que un rol no tiene en SECCIONES no
// recibe ruta, así que su dirección lleva al inicio de ese rol.
const CONTENIDO: Record<string, (usuario: UsuarioSesion) => ReactNode> = {
  '/equipos': () => <Equipos />,
  '/inventario': () => <Inventario />,
  '/prestamos': (usuario) => <SeccionPrestamos usuario={usuario} />,
};

// Sin sesión vigente, pantallaPara decide qué se ve (cargando, login o cambio de contraseña) SIN
// tocar la dirección: al entrar, la persona llega a la página que había pedido. Con sesión, la
// pantalla la elige la dirección (React Router).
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
    case 'con-sesion':
      if (actual.usuario.rol !== 'usuario') {
        return (
          <Shell usuario={actual.usuario} cerrarSesion={cerrarSesion}>
            <RutasConBarraLateral usuario={actual.usuario} />
          </Shell>
        );
      }
      // El usuario aún no tiene secciones: ve el estado del servidor en "/".
      pantalla = (
        <Routes>
          <Route
            path="/"
            element={
              <>
                <BarraDeSesion usuario={actual.usuario} cerrarSesion={cerrarSesion} />
                <PanelEstado />
              </>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      );
      break;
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

// Una ruta por cada sección del rol ("/prestamos/*" incluye sus subpáginas). "/" y cualquier
// otra dirección llevan al inicio del rol.
function RutasConBarraLateral({ usuario }: { usuario: UsuarioSesion }) {
  return (
    <Routes>
      {SECCIONES[usuario.rol].map((seccion) => (
        <Route
          key={seccion.ruta}
          path={`${seccion.ruta}/*`}
          element={CONTENIDO[seccion.ruta](usuario)}
        />
      ))}
      <Route path="*" element={<Navigate to={inicioDe(usuario.rol)} replace />} />
    </Routes>
  );
}
