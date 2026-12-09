import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (title: string, options?: { description?: string; variant?: ToastVariant; durationMs?: number }) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  dismissToast: () => {},
});

export const useToast = (): ToastContextValue => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      title: string,
      options?: { description?: string; variant?: ToastVariant; durationMs?: number }
    ) => {
      const id = `TOAST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const variant = options?.variant || 'success';
      const durationMs = options?.durationMs ?? 3600;

      setToasts((prev) => [{ id, title, description: options?.description, variant }, ...prev].slice(0, 4));

      if (typeof window !== 'undefined' && durationMs > 0) {
        const tid = window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, tid);
      }
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((tid) => window.clearTimeout(tid));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 w-[min(360px,calc(100vw-2rem))] pointer-events-none no-print"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const borderClass =
              toast.variant === 'error'
                ? 'border-rose-500/60'
                : toast.variant === 'warning'
                ? 'border-amber-500/60'
                : toast.variant === 'info'
                ? 'border-cyan-500/60'
                : 'border-emerald-500/60';
            const Icon =
              toast.variant === 'error'
                ? XCircle
                : toast.variant === 'warning'
                ? AlertTriangle
                : toast.variant === 'info'
                ? Info
                : CheckCircle2;
            const iconColor =
              toast.variant === 'error'
                ? 'text-[#EF4444]'
                : toast.variant === 'warning'
                ? 'text-[#F59E0B]'
                : toast.variant === 'info'
                ? 'text-cyan-400'
                : 'text-[#10B981]';

            return (
              <motion.div
                key={toast.id}
                role="status"
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className={`pointer-events-auto rounded-lg border ${borderClass} bg-[#0F172A]/95 backdrop-blur-md text-slate-100 shadow-lg px-3.5 py-2.5 flex items-start gap-2.5`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-50 leading-snug">
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                      {toast.description}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded text-slate-400 hover:text-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};
