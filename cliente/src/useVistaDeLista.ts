import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { parametrosDeVista, vistaDesdeUrl } from './prestamos.ts';
import type { VistaLista } from './prestamos.ts';

// Cuánto espera el buscador después de la última tecla antes de pedir (no una petición por tecla).
const ESPERA_BUSQUEDA_MS = 300;

// La vista de la lista de préstamos (filtro, búsqueda y página), que vive en la dirección
// (?estado=…&q=…&pagina=…), y todo lo que mantiene la dirección y el cuadro de búsqueda en paso.
// La pantalla solo dibuja: lee `vista`, escribe en el cuadro con `escrito` / `setEscrito`, y cambia
// de filtro o de página con `irA`.
//
// - `vista`: lo que dice la dirección ahora.
// - `escrito` / `setEscrito`: el texto del cuadro. Pasa a la dirección tras una pausa corta
//   (siempre desde la página 1). Se guarda aparte porque la dirección lo recorta, y escribir
//   "ana " con el espacio final no debe perderlo. Si la dirección cambia por fuera (atrás,
//   adelante), el texto la sigue.
// - `irA(cambios)`: cambia de filtro o de página reescribiendo la dirección (sin la búsqueda a
//   medias: esa la escribe la pausa). Pedir lo que ya se pidió no escribe otra entrada en el
//   historial: un doble clic llega antes de que la dirección cambie, así que se compara con lo
//   último pedido y no solo con la vista de este render.
// - `corregirPagina(real)`: si se pidió una página que no existe (?pagina=999) y el servidor
//   devolvió la última, la dirección se corrige a esa, sin entrada nueva en el historial.
// - `parametros`: la dirección como texto, para que el detalle de un préstamo sepa a qué vista
//   volver.
export function useVistaDeLista() {
  const [params, setParams] = useSearchParams();
  const vista = vistaDesdeUrl(params);
  const parametros = params.toString();

  // La dirección de ahora, para leerla cuando vence una espera sin que el efecto dependa de ella:
  // si dependiera, cada cambio de dirección lo reiniciaría y escribiría una navegación de más.
  const direccion = useRef({ params, setParams });
  useEffect(() => {
    direccion.current = { params, setParams };
  });

  const [escrito, setEscrito] = useState(vista.q);
  useEffect(() => {
    const espera = setTimeout(() => {
      const { params: actuales, setParams: escribir } = direccion.current;
      const actual = vistaDesdeUrl(actuales);
      const q = escrito.trim();
      // Si la dirección ya tiene esta búsqueda no hay nada que escribir (ni una entrada nueva).
      if (q === actual.q) return;
      escribir(parametrosDeVista({ ...actual, q, pagina: 1 }), { replace: true });
    }, ESPERA_BUSQUEDA_MS);
    return () => clearTimeout(espera);
  }, [escrito]);
  // Ajuste durante el render (lo que React recomienda en vez de un efecto): cuando la dirección
  // trae otra búsqueda, el texto la sigue.
  const [qVista, setQVista] = useState(vista.q);
  if (qVista !== vista.q) {
    setQVista(vista.q);
    setEscrito((actual) => (actual.trim() === vista.q ? actual : vista.q));
  }

  const ultimaPedida = useRef(parametrosDeVista(vista).toString());
  useEffect(() => {
    ultimaPedida.current = parametrosDeVista(
      vistaDesdeUrl(new URLSearchParams(parametros)),
    ).toString();
  }, [parametros]);

  function irA(cambios: Partial<VistaLista>) {
    const siguiente = parametrosDeVista({ ...vista, ...cambios });
    if (siguiente.toString() === ultimaPedida.current) return;
    ultimaPedida.current = siguiente.toString();
    setParams(siguiente);
  }

  const corregirPagina = useCallback((real: number) => {
    const { params: actuales, setParams: escribir } = direccion.current;
    const actual = vistaDesdeUrl(actuales);
    if (actual.pagina === real) return;
    escribir(parametrosDeVista({ ...actual, pagina: real }), { replace: true });
  }, []);

  return { vista, escrito, setEscrito, irA, corregirPagina, parametros };
}
