import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type PanInfo } from "motion/react";
import { memo, useRef, useState, type KeyboardEvent } from "react";
import { haptic } from "../haptics";
import { COMMIT_RATIO, flickVelocity, relativeTime, shouldCommit, type PointerSample, swipeAction, swipeLabel, type SwipeAction, type SwipeDirection, type Task } from "../logic";
import { STATUS_ICON, Trash } from "./Icons";

type Props = {
  task: Task;
  now: number;
  index: number;
  onAction: (task: Task, action: SwipeAction) => void;
  onOpen: (task: Task) => void;
};

function tone(action: SwipeAction): string {
  return action.kind === "delete" ? "delete" : action.to;
}

function ActionIcon({ action }: { action: SwipeAction }) {
  const Icon = action.kind === "delete" ? Trash : STATUS_ICON[action.to];
  return <Icon size={20} strokeWidth={2.4} />;
}

export const TaskCard = memo(function TaskCard({ task, now, index, onAction, onOpen }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const reduce = useReducedMotion();
  const [armed, setArmed] = useState<SwipeDirection | null>(null);
  const [leaving, setLeaving] = useState(false);
  // A drag must never end as a tap (which would open the sheet).
  const dragged = useRef(false);
  const samples = useRef<PointerSample[]>([]);
  const right = swipeAction(task.status, "right");
  const left = swipeAction(task.status, "left");

  const width = () => ref.current?.offsetWidth ?? 320;
  const reveal = useTransform(x, (v) => Math.min(1, Math.abs(v) / (width() * COMMIT_RATIO)));
  const leftOpacity = useTransform(x, (v) => (v > 0 ? 1 : 0));
  const rightOpacity = useTransform(x, (v) => (v < 0 ? 1 : 0));
  const iconScale = useTransform(reveal, [0, 1], [0.6, 1]);
  const tilt = useTransform(x, [-400, 0, 400], [-2.5, 0, 2.5]);

  // Haptic tick and visual "armed" state when crossing the commit line.
  useMotionValueEvent(x, "change", (v) => {
    const past = Math.abs(v) >= width() * COMMIT_RATIO ? (v > 0 ? "right" : "left") : null;
    if (past !== armed) {
      if (past) haptic(10);
      setArmed(past);
    }
  });

  async function fling(direction: SwipeDirection, velocity = 0) {
    setLeaving(true);
    haptic(16);
    const target = (direction === "right" ? 1 : -1) * (width() + 48);
    await animate(x, target, reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 46, velocity });
    onAction(task, direction === "right" ? right : left);
  }

  function onDragEnd(event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) {
    const velocity = flickVelocity(samples.current, event.timeStamp);
    if (shouldCommit(info.offset.x, velocity, width())) {
      void fling(info.offset.x > 0 ? "right" : "left", velocity);
    } else {
      animate(x, 0, { type: "spring", stiffness: 600, damping: 38 });
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowRight") void fling("right");
    else if (e.key === "ArrowLeft") void fling("left");
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(task);
    }
  }

  return (
    <motion.li
      layout="position"
      className="task-row"
      data-testid="task"
      data-status={task.status}
      initial={reduce ? false : { opacity: 0, y: 18, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 420, damping: 32, delay: Math.min(index, 8) * 0.035 } }}
      exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.18 } }}
    >
      <motion.div className={`swipe-bg swipe-left tone-${tone(right)}${armed === "right" ? " armed" : ""}`} style={{ opacity: leftOpacity }} aria-hidden="true">
        <motion.span className="swipe-chip" style={{ scale: iconScale }}>
          <ActionIcon action={right} />
          <span>{swipeLabel(right)}</span>
        </motion.span>
      </motion.div>
      <motion.div className={`swipe-bg swipe-right tone-${tone(left)}${armed === "left" ? " armed" : ""}`} style={{ opacity: rightOpacity }} aria-hidden="true">
        <motion.span className="swipe-chip" style={{ scale: iconScale }}>
          <span>{swipeLabel(left)}</span>
          <ActionIcon action={left} />
        </motion.span>
      </motion.div>

      <motion.div
        ref={ref}
        className={`task-card glass status-${task.status}`}
        style={{ x, rotate: tilt }}
        drag={leaving ? false : "x"}
        dragDirectionLock
        dragMomentum={false}
        dragElastic={0}
        dragSnapToOrigin={false}
        onPointerDown={(e) => {
          dragged.current = false;
          samples.current = [{ x: e.clientX, t: e.timeStamp }];
        }}
        onPointerMove={(e) => {
          samples.current.push({ x: e.clientX, t: e.timeStamp });
          if (samples.current.length > 12) samples.current.shift();
        }}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={onDragEnd}
        onTap={() => {
          if (!leaving && !dragged.current) onOpen(task);
        }}
        whileTap={{ scale: 0.985 }}
        tabIndex={0}
        role="button"
        aria-label={`${task.text}。右フリックで${swipeLabel(right)}、左フリックで${swipeLabel(left)}`}
        onKeyDown={onKeyDown}
      >
        <span className={`status-dot dot-${task.status}`} aria-hidden="true">
          {task.status === "done" && (
            <svg viewBox="0 0 24 24" width="14" height="14">
              <motion.path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.1 }} />
            </svg>
          )}
        </span>
        <span className="task-body">
          <span className="task-text" data-testid="task-text">
            {task.text}
          </span>
          <span className="task-meta">{relative(task, now)}</span>
        </span>
      </motion.div>
    </motion.li>
  );
});

function relative(task: Task, now: number) {
  return relativeTime(task.status === "todo" ? task.createdAt : task.updatedAt, now);
}
