import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ERROR_NOTIFICATION_EVENT, userErrorMessage } from '../lib/userErrors';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  notify: (message: string, variant?: ToastVariant) => void;
  dismissErrors: () => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissErrors = useCallback(() => setToasts(previous => previous.filter(item => item.variant !== 'error')), []);

  const notify = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      message = variant === 'error' ? userErrorMessage(message) : message;
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => prev.some(t => t.message === message && t.variant === variant) ? prev : [...prev.slice(-3), { id, message, variant }]);
      if (variant !== 'error') setTimeout(() => {
        dismiss(id);
      }, 4200);
    },
    [dismiss],
  );

  useEffect(() => {
    const listener = (event: Event) => {
      const message = (event as CustomEvent<unknown>).detail;
      if (typeof message === 'string') notify(message, 'error');
    };
    window.addEventListener(ERROR_NOTIFICATION_EVENT, listener);
    return () => window.removeEventListener(ERROR_NOTIFICATION_EVENT, listener);
  }, [notify]);

  return (
    <ToastContext.Provider value={{ notify, dismissErrors }}>
      {children}
      <div
        aria-live="polite"
        className="app-notifications fixed bottom-5 right-5 z-[100] pointer-events-none flex flex-col gap-2 max-w-sm no-print"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.variant === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            style={{ pointerEvents: t.variant === 'error' ? 'auto' : 'none' }}
            className="flex items-center gap-3 px-4 py-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm text-sm"
          >
            {t.variant === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            {t.variant === 'error' && (
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            )}
            {t.variant === 'info' && (
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="flex-1 min-w-0 break-words leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="pointer-events-auto min-h-11 min-w-11 p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
