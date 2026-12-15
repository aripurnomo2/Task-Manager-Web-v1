import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

const SHOW_MS = 4000;
const ToastContext = createContext<((message: string) => void) | null>(null);

export function useToast(): (message: string) => void {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("useToast needs a ToastProvider.");
  return toast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const [serial, setSerial] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((next: string) => {
    clearTimeout(timer.current);
    setMessage(next);
    setSerial((n) => n + 1);
    timer.current = setTimeout(() => setMessage(""), SHOW_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toast-region" role="status">
        {message && <p className="toast" key={serial}>{message}</p>}
      </div>
    </ToastContext.Provider>
  );
}
