import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import type { ToastMessage } from "../types";

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const styles = {
          success: "border-emerald-500/40 bg-zinc-900 text-emerald-400",
          info: "border-zinc-700 bg-zinc-900 text-sky-400",
          warning: "border-amber-500/40 bg-zinc-900 text-amber-400",
          error: "border-rose-500/40 bg-zinc-900 text-rose-400",
        }[t.variant];

        const Icon = {
          success: CheckCircle2,
          info: Info,
          warning: AlertTriangle,
          error: XCircle,
        }[t.variant];

        return (
          <div
            key={t.id}
            role={t.variant === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border shadow-lg ${styles}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-zinc-100">{t.title}</div>
              {t.description && (
                <div className="text-xs text-zinc-400 mt-0.5 break-words">{t.description}</div>
              )}
            </div>
            <button
              aria-label="Dismiss"
              onClick={() => onDismiss(t.id)}
              className="text-zinc-500 hover:text-zinc-200 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
