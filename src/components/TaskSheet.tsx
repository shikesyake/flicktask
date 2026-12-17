import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { STATUSES, STATUS_LABEL, relativeTime, type Status, type Task } from "../logic";
import { STATUS_ICON, Sparkle, Trash } from "./Icons";
import { Sheet } from "./Sheet";

type Props = {
  task: Task | null;
  onClose: () => void;
  onText: (id: string, text: string) => void;
  onStatus: (id: string, status: Status) => void;
  onDelete: (task: Task) => void;
  onBreakdown: (task: Task) => Promise<boolean>;
};

export function TaskSheet({ task, onClose, onText, onStatus, onDelete, onBreakdown }: Props) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Task | null>(task);

  // Keep the last task rendered while the sheet animates out.
  useEffect(() => {
    if (task) {
      setShown(task);
      setDraft(task.text);
    }
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = task ?? shown;

  function saveText() {
    if (!current) return;
    const text = draft.trim();
    if (text && text !== current.text) onText(current.id, text);
  }

  function close() {
    saveText();
    onClose();
  }

  return (
    <Sheet open={Boolean(task)} onClose={close} label="タスク" testId="task-sheet">
      {current && (
        <div className="sheet-body">
          <textarea
            className="sheet-text"
            data-testid="task-edit"
            value={draft}
            maxLength={2000}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveText}
            aria-label="タスクの内容"
          />
          <div className="status-picker" role="radiogroup" aria-label="ステータス">
            {STATUSES.map((s) => {
              const Icon = STATUS_ICON[s];
              const active = (task ?? current).status === s;
              return (
                <button
                  key={s}
                  role="radio"
                  aria-checked={active}
                  data-testid={`set-${s}`}
                  className={`status-option tone-${s}${active ? " active" : ""}`}
                  onClick={() => onStatus(current.id, s)}
                >
                  {active && <motion.span layoutId="status-option-pill" className="status-option-pill" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                  <Icon size={18} />
                  <span>{STATUS_LABEL[s]}</span>
                </button>
              );
            })}
          </div>
          <div className="sheet-actions">
            <motion.button
              className={`pill-btn ai${busy ? " busy" : ""}`}
              data-testid="ai-breakdown"
              whileTap={{ scale: 0.95 }}
              disabled={busy}
              onClick={async () => {
                saveText();
                setBusy(true);
                try {
                  if (await onBreakdown({ ...current, text: draft.trim() || current.text })) onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Sparkle size={18} />
              {busy ? "分解中…" : "AIで細分化"}
            </motion.button>
            <motion.button className="pill-btn danger" data-testid="delete" whileTap={{ scale: 0.95 }} onClick={() => onDelete(current)}>
              <Trash size={18} />
              削除
            </motion.button>
          </div>
          <p className="sheet-meta">
            作成 {relativeTime(current.createdAt, Date.now())} ・ 更新 {relativeTime(current.updatedAt, Date.now())}
          </p>
        </div>
      )}
    </Sheet>
  );
}
