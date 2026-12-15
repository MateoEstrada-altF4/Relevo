import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import type { ListaAvisos } from './avisos.ts';
import type { ListaMisAvisos } from './misPrestamos.ts';
import { useCarga } from './useCarga.ts';
import type { Carga } from './useCarga.ts';

// Cada cuánto se vuelve a pedir la lista aunque nadie cambie de pantalla.
export const REFRESCO_AVISOS_MS = 5 * 60 * 1000;

interface ValorAvisos {
  carga: Carga<ListaAvisos>;
  recargar: () => Promise<boolean>;
}

const ContextoAvisos = createContext<ValorAvisos | null>(null);

// Los avisos del rol usuario (GET /api/mis-avisos) son otros datos: solo los suyos, sin revisión
// ni mantenimientos. Van en su propio contexto para no mezclar las dos formas.
interface ValorMisAvisos {
  carga: Carga<ListaMisAvisos>;
  recargar: () => Promise<boolean>;
}

const ContextoMisAvisos = createContext<ValorMisAvisos | null>(null);

async function leerAvisos(signal: AbortSignal): Promise<Respuesta<ListaAvisos>> {
  return pedir<ListaAvisos>('/api/avisos', { signal });
}

// Vuelve a pedir al cambiar de pantalla y cada cinco minutos (no hay tiempo real). La primera vez
// ya la pidió useCarga al montarse.
export function useRefrescoDeAvisos(recargar: () => Promise<boolean>) {
  const { pathname } = useLocation();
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
}

// Los avisos abiertos, pedidos UNA vez para toda la sesión: los comparten el contador de la barra
// lateral y la pantalla de Avisos, así el número y la lista no se contradicen.
export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const { carga, recargar } = useCarga(leerAvisos);
  useRefrescoDeAvisos(recargar);
  return <ContextoAvisos.Provider value={{ carga, recargar }}>{children}</ContextoAvisos.Provider>;
}

async function leerMisAvisos(signal: AbortSignal): Promise<Respuesta<ListaMisAvisos>> {
  return pedir<ListaMisAvisos>('/api/mis-avisos', { signal });
}

// Lo mismo para el rol usuario, con sus propios avisos.
export function ProveedorMisAvisos({ children }: { children: ReactNode }) {
  const { carga, recargar } = useCarga(leerMisAvisos);
  useRefrescoDeAvisos(recargar);
  return (
    <ContextoMisAvisos.Provider value={{ carga, recargar }}>{children}</ContextoMisAvisos.Provider>
  );
}

export function useAvisosCompartidos(): ValorAvisos {
  const valor = useContext(ContextoAvisos);
  if (valor === null) throw new Error('useAvisosCompartidos va dentro de un ProveedorAvisos');
  return valor;
}

export function useMisAvisosCompartidos(): ValorMisAvisos {
  const valor = useContext(ContextoMisAvisos);
  if (valor === null) throw new Error('useMisAvisosCompartidos va dentro de un ProveedorMisAvisos');
  return valor;
}

// Cuántos avisos abiertos hay, sea cual sea el rol: la barra lateral lo muestra junto a «Avisos».
// Lee los dos contextos (un hook no puede llamarse según una condición) y usa el que exista.
export function useTotalDeAvisos(): number {
  const delPersonal = useContext(ContextoAvisos);
  const delUsuario = useContext(ContextoMisAvisos);
  const carga = (delPersonal ?? delUsuario)?.carga;
  return carga?.estado === 'listo' ? carga.datos.total : 0;
}
