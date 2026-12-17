import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flickVelocity, type PointerSample } from "../logic";
import { Close } from "./Icons";

type Props = { open: boolean; onClose: () => void; label: string; children: ReactNode; testId?: string };

/** Glass bottom sheet: springs up; drag the handle down (or tap outside) to dismiss. */
export function Sheet({ open, onClose, label, children, testId }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="sheet-layer" key="layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
          <Panel label={label} testId={testId} onClose={onClose}>
            {children}
          </Panel>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Panel({ label, testId, onClose, children }: Omit<Props, "open">) {
  // Extra offset while the handle is dragged, on top of the enter/exit animation.
  const dragY = useMotionValue(0);
  const drag = useRef<{ startY: number; samples: PointerSample[] } | null>(null);

  // The handle drag is tracked from raw pointer events (not a frame-batched
  // gesture), so even a very quick swipe down is always recognised.
  function down(e: ReactPointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, samples: [{ x: e.clientY, t: e.timeStamp }] };
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    dragY.set(dy > 0 ? dy : dy * 0.08);
    d.samples.push({ x: e.clientY, t: e.timeStamp });
    if (d.samples.length > 12) d.samples.shift();
  }
  function up(e: ReactPointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dy = e.clientY - d.startY;
    const velocity = flickVelocity(d.samples, e.timeStamp);
    if (dy > 110 || (velocity > 600 && dy > 20)) onClose();
    else animate(dragY, 0, { type: "spring", stiffness: 500, damping: 40 });
  }

  return (
    <motion.section
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid={testId}
      className="sheet"
      initial={{ y: "105%" }}
      animate={{ y: 0 }}
      exit={{ y: "105%" }}
      transition={{ type: "spring", stiffness: 420, damping: 40 }}
    >
      <motion.div className="sheet-inner glass-strong" style={{ y: dragY }}>
        <div className="sheet-handle" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true">
          <span />
        </div>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="閉じる">
          <Close size={18} />
        </button>
        {children}
      </motion.div>
    </motion.section>
  );
}
