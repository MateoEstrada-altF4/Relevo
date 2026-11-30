import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  BotonPrimario,
  Campo,
  MensajeDeError,
  TarjetaFormulario,
} from './components/formulario.tsx';

// Formulario de inicio de sesión. `alEnviar` devuelve null si salió bien o el mensaje de error.
// `vencida` indica que se llegó aquí porque la sesión venció: se explica antes de pedir los datos.
export default function Login({
  alEnviar,
  vencida,
}: {
  alEnviar: (email: string, password: string) => Promise<string | null>;
  vencida: boolean;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);
    const resultado = await alEnviar(email, password);
    // Si salió bien, esta pantalla desaparece, así que solo se actualiza el estado al fallar.
    if (resultado !== null) {
      setError(resultado);
      setEnviando(false);
    }
  }

  return (
    <TarjetaFormulario
      titulo="Iniciar sesión"
      descripcion="Entra con tu correo y tu contraseña."
      alEnviar={enviar}
    >
      {/* role="status" lo anuncia el lector de pantalla sin interrumpir, como un aviso y no un error. */}
      {vencida && (
        <p
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          Tu sesión venció. Vuelve a iniciar sesión para continuar.
        </p>
      )}
      <Campo
        etiqueta="Correo"
        tipo="email"
        valor={email}
        alCambiar={setEmail}
        autoComplete="username"
      />
      <Campo
        etiqueta="Contraseña"
        tipo="password"
        valor={password}
        alCambiar={setPassword}
        autoComplete="current-password"
      />
      <MensajeDeError mensaje={error} />
      <BotonPrimario enviando={enviando} texto="Entrar" textoEnviando="Entrando…" />
    </TarjetaFormulario>
  );
}
