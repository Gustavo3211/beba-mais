import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * `true` enquanto o app está em primeiro plano.
 * Usado para pausar polling em background e disparar refresh ao voltar
 * (o SO pode ter matado o SSE enquanto o app estava fechado).
 */
export function useAppActive(): boolean {
  const [isActive, setIsActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    setIsActive(AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', (next) => {
      setIsActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  return isActive;
}
