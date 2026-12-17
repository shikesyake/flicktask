import { AnimatePresence, motion } from "motion/react";
import { STATUSES, STATUS_LABEL, type Status } from "../logic";

type Props = { value: Status; counts: Record<Status, number>; onChange: (s: Status) => void };

export function Segmented({ value, counts, onChange }: Props) {
  return (
    <div className="segmented glass" role="tablist" aria-label="ステータス">
      {STATUSES.map((s) => (
        <button
          key={s}
          role="tab"
          aria-selected={value === s}
          data-testid={`tab-${s}`}
          className={`segment${value === s ? " active" : ""}`}
          onClick={() => onChange(s)}
        >
          {value === s && <motion.span layoutId="segment-pill" className="segment-pill" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
          <span className="segment-label">{STATUS_LABEL[s]}</span>
          <span className="segment-count" data-testid={`count-${s}`} data-count={counts[s]}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={counts[s]}
                initial={{ y: -10, opacity: 0, scale: 0.6 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 10, opacity: 0, scale: 0.6 }}
                transition={{ type: "spring", stiffness: 600, damping: 30 }}
              >
                {counts[s]}
              </motion.span>
            </AnimatePresence>
          </span>
        </button>
      ))}
    </div>
  );
}
