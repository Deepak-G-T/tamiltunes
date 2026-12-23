import React from 'react';
import { X } from 'lucide-react';

const Toast = ({ toast, onDismiss }) => {
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="toast"
      style={{ zIndex: 100001 }}
      className="fixed top-[calc(1rem+var(--safe-top))] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-sm flex items-center gap-2 rounded-xl bg-zinc-900/95 border border-amber-500/40 text-amber-200 text-sm px-4 py-2 shadow-2xl"
    >
      <span className="flex-1">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => { toast.action.onClick(); onDismiss(); }}
          className="min-h-11 px-3 rounded-full bg-brand-500 hover:bg-brand-400 text-black text-xs font-bold whitespace-nowrap inline-flex items-center justify-center"
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="min-h-11 min-w-11 -mr-2 inline-flex items-center justify-center text-zinc-400 hover:text-white">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

export default Toast;
