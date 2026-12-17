import { AnimatePresence, motion, useDragControls, type PanInfo } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { Close } from "./Icons";

type Props = { open: boolean; onClose: () => void; label: string; children: ReactNode; testId?: string };

/** Glass bottom sheet: springs up, drag the handle down (or tap outside) to dismiss. */
export function Sheet({ open, onClose, label, children, testId }: Props) {
  const controls = useDragControls();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  function onDragEnd(_: unknown, info: PanInfo) {
    if (info.offset.y > 110 || info.velocity.y > 600) onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="sheet-layer" key="layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={label}
            data-testid={testId}
            className="sheet glass-strong"
            initial={{ y: "105%" }}
            animate={{ y: 0 }}
            exit={{ y: "105%" }}
            transition={{ type: "spring", stiffness: 420, damping: 40 }}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            onDragEnd={onDragEnd}
          >
            <div className="sheet-handle" onPointerDown={(e) => controls.start(e)} aria-hidden="true">
              <span />
            </div>
            <button className="icon-btn sheet-close" onClick={onClose} aria-label="閉じる">
              <Close size={18} />
            </button>
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
