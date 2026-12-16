import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { clasesDeBoton } from './Controles.tsx';

// Un enlace con aspecto de botón: lleva a otra pantalla (un <button> no es un enlace: no se abre
// en otra pestaña ni lo anuncia como enlace el lector de pantalla).
export default function EnlaceBoton({
  a,
  variante = 'primario',
  estado,
  etiqueta,
  children,
}: {
  a: string;
  variante?: 'primario' | 'secundario' | 'texto';
  estado?: unknown;
  // Texto para el lector de pantalla cuando el visible no basta («Ver préstamo» de qué equipo).
  etiqueta?: string;
  children: ReactNode;
}) {
  return (
    <Link to={a} state={estado} aria-label={etiqueta} className={clasesDeBoton(variante)}>
      {children}
    </Link>
  );
}
