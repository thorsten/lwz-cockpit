import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';

type Show = (text: string, bad?: boolean) => void;
const ToastContext = createContext<Show>(() => undefined);

/** Kurze Rückmeldung am unteren Rand: showToast('Gespeichert') */
export const useToast = (): Show => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback<Show>((text, bad = false) => {
    clearTimeout(timer.current);
    setToast({ text, bad });
    // Fehler bleiben länger stehen, damit man sie lesen kann
    timer.current = setTimeout(() => setToast(null), bad ? 7000 : 2500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <output aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex justify-center px-4 md:bottom-6">
        {toast && (
          <p className={`max-w-xl rounded-xl px-5 py-3 font-medium shadow-lg ${toast.bad ? 'bg-bad text-paper' : 'bg-ink text-paper'}`}>{toast.text}</p>
        )}
      </output>
    </ToastContext.Provider>
  );
}
