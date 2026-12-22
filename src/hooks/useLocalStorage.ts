import { useEffect, useState } from 'react';

export function useLocalStorage<T>(key: string, initialValue: T): [T, React.Dispatch<React.SetStateAction<T>>, () => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored !== null) {
        return JSON.parse(stored) as T;
      }
    } catch {
      // Ignora errores de almacenamiento en entornos restringidos
    }
    return initialValue;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignora errores de cuota
    }
  }, [key, value]);

  const reset = () => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // noop
    }
    setValue(initialValue);
  };

  return [value, setValue, reset];
}
