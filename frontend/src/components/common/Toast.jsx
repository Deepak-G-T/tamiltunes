import React from 'react';
import { X } from 'lucide-react';

const Toast = ({ toast, onDismiss, isFullScreen = false, isQueueOpen = false }) => {
  if (!toast) return null;
  const posClass = isFullScreen
    ? 'top-[calc(4.75rem+var(--safe-top))] left-1/2 -translate-x-1/2'
    : isQueueOpen
      ? 'top-[calc(0.5rem+var(--safe-top))] left-1/2 -translate-x-1/2 md:top-auto md:bottom-24 md:right-4 md:left-auto md:translate-x-0'
      : 'top-[calc(4.75rem+var(--safe-top))] left-1/2 -translate-x-1/2 md:top-auto md:bottom-24 md:right-4 md:left-auto md:translate-x-0';
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="toast"
      style={{ zIndex: 100001 }}
      className={`fixed ${posClass} w-[calc(100%-2rem)] max-w-sm flex items-center gap-2 rounded-xl bg-zinc-900/95 border border-amber-500/40 text-amber-200 text-sm px-4 py-2 shadow-2xl backdrop-blur-md`}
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
