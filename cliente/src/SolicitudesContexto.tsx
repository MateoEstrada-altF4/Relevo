import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { pedir } from './api.ts';
import type { Respuesta } from './api.ts';
import { useRefrescoDeAvisos } from './AvisosContexto.tsx';
import { urlSolicitudes } from './solicitudes.ts';
import type { PaginaSolicitudes } from './solicitudes.ts';
import { useCarga } from './useCarga.ts';
import type { Carga } from './useCarga.ts';

interface ValorSolicitudes {
  carga: Carga<PaginaSolicitudes>;
  recargar: () => Promise<boolean>;
}

const ContextoSolicitudes = createContext<ValorSolicitudes | null>(null);

async function leerPendientes(signal: AbortSignal): Promise<Respuesta<PaginaSolicitudes>> {
  return pedir<PaginaSolicitudes>(urlSolicitudes({ filtro: 'en_revision', pagina: 1 }), { signal });
}

// Las solicitudes en revisión del encargado, pedidas UNA vez para toda la sesión: de ellas sale el
// número junto a «Solicitudes» en la barra lateral, visible desde cualquier pantalla. Se refresca
// como los avisos (al cambiar de pantalla y cada cinco minutos); la bandeja además lo pide al
// instante cuando se responde una, con `recargar`.
export function ProveedorSolicitudes({ children }: { children: ReactNode }) {
  const { carga, recargar } = useCarga(leerPendientes);
  useRefrescoDeAvisos(recargar);
  return (
    <ContextoSolicitudes.Provider value={{ carga, recargar }}>
      {children}
    </ContextoSolicitudes.Provider>
  );
}

// Para la bandeja: recargar el contador tras responder. Sin proveedor (otros roles) no hace nada.
export function useRecargarSolicitudes(): () => Promise<boolean> {
  const valor = useContext(ContextoSolicitudes);
  return valor?.recargar ?? (() => Promise.resolve(false));
}

// Cuántas solicitudes esperan respuesta (0 mientras carga, si falla o si el rol no las atiende).
export function useTotalDeSolicitudes(): number {
  const carga = useContext(ContextoSolicitudes)?.carga;
  return carga?.estado === 'listo' ? carga.datos.conteos.enRevision : 0;
}
