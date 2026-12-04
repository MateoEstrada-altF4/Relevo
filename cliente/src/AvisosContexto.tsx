import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { ListaAvisos } from './avisos.ts';
import { useCarga } from './useCarga.ts';
import type { Carga } from './useCarga.ts';

// Cada cuánto se vuelve a pedir la lista aunque nadie cambie de pantalla.
export const REFRESCO_AVISOS_MS = 5 * 60 * 1000;

interface ValorAvisos {
  carga: Carga<ListaAvisos>;
  recargar: () => Promise<boolean>;
}

const ContextoAvisos = createContext<ValorAvisos | null>(null);

async function leerAvisos(signal: AbortSignal): Promise<Respuesta<ListaAvisos>> {
  return pedir<ListaAvisos>('/api/avisos', { signal });
}

// Los avisos abiertos, pedidos UNA vez para toda la sesión: los comparten el contador de la barra
// lateral y la pantalla de Avisos, así el número y la lista no se contradicen. Se piden al entrar,
// al cambiar de pantalla y cada cinco minutos (no hay tiempo real).
export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const { carga, recargar } = useCarga(leerAvisos);
  const { pathname } = useLocation();

  // Al cambiar de pantalla se vuelve a pedir; la primera vez ya la pidió useCarga al montarse.
  const primeraVez = useRef(true);
  useEffect(() => {
    if (primeraVez.current) {
      primeraVez.current = false;
      return;
    }
    void recargar();
  }, [pathname, recargar]);

  useEffect(() => {
    const reloj = setInterval(() => void recargar(), REFRESCO_AVISOS_MS);
    return () => clearInterval(reloj);
  }, [recargar]);

  return <ContextoAvisos.Provider value={{ carga, recargar }}>{children}</ContextoAvisos.Provider>;
}

export function useAvisosCompartidos(): ValorAvisos {
  const valor = useContext(ContextoAvisos);
  if (valor === null) throw new Error('useAvisosCompartidos va dentro de un ProveedorAvisos');
  return valor;
}
