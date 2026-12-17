import { AnimatePresence, motion } from "motion/react";
import { Undo } from "./Icons";

export type ToastState = { id: number; text: string; undo?: () => void } | null;

export function Toast({ toast, onDone }: { toast: ToastState; onDone: () => void }) {
  return (
    <div className="toast-wrap" aria-live="polite">
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div
            key={toast.id}
            className="toast glass-strong"
            data-testid="toast"
            initial={{ y: 24, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
          >
            <span>{toast.text}</span>
            {toast.undo && (
              <button
                className="toast-action"
                data-testid="undo"
                onClick={() => {
                  toast.undo?.();
                  onDone();
                }}
              >
                <Undo size={16} />
                元に戻す
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
