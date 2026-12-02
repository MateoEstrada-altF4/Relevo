import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { leerMarca } from './prestamos.ts';

// Una marca que otra pantalla dejó en `location.state` al navegar hasta aquí (el aviso
// "Préstamo eliminado", la confirmación de "registrado"…). Devuelve su valor y una función para
// descartarla.
//
// La marca se copia a un estado propio y se borra enseguida del historial: el navegador guarda el
// "state" de cada entrada y lo devuelve al recargar o al volver atrás, y entonces el aviso saldría
// otra vez. Así solo se ve justo después de la acción. `valido` decide si el valor tiene la forma
// esperada; si no la tiene se ignora (y se borra igual).
export function useMarcaDeNavegacion<T>(
  clave: string,
  valido: (valor: unknown) => valor is T,
): [T | null, () => void] {
  const ubicacion = useLocation();
  const navegar = useNavigate();
  const { presente, valor: leido } = leerMarca(ubicacion.state, clave, valido);
  const [valor, setValor] = useState<T | null>(leido);
  useEffect(() => {
    if (presente) {
      void navegar(
        { pathname: ubicacion.pathname, search: ubicacion.search },
        { replace: true, state: null },
      );
    }
  }, [presente, navegar, ubicacion.pathname, ubicacion.search]);
  return [valor, () => setValor(null)];
}
