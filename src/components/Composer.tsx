import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { haptic } from "../haptics";
import { normalizeMemo } from "../logic";
import { getDraft, saveDraft } from "../store";
import { ArrowUp, Sparkle } from "./Icons";

type Props = {
  onSubmit: (text: string) => void;
  onAi: (text: string) => Promise<boolean>;
};

/**
 * The memo field is plain HTML in index.html, so it is focused and typeable
 * before any JavaScript has loaded. This component attaches to that element
 * (never re-creating it, so focus, caret and keyboard survive) and renders the
 * buttons into it through a portal.
 */
export function Composer({ onSubmit, onAi }: Props) {
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    const field = document.getElementById("memo") as HTMLTextAreaElement | null;
    const shell = document.getElementById("composer");
    if (!field || !shell) return;
    fieldRef.current = field;
    setActions(document.getElementById("composer-actions"));
    shell.classList.add("ready");

    // Keep whatever was typed before the app loaded; otherwise restore the draft.
    if (!field.value) field.value = getDraft();
    setText(field.value);
    autosize(field);
    if (document.activeElement !== field && !matchMedia("(hover: none)").matches) field.focus();

    const onInput = () => {
      autosize(field);
      setText(field.value);
      saveDraft(field.value);
    };
    field.addEventListener("input", onInput);
    return () => field.removeEventListener("input", onInput);
  }, []);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const onKey = (e: KeyboardEvent) => {
      // Enter adds the memo; Shift+Enter is a new line; never while an IME is composing.
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submit();
      }
    };
    field.addEventListener("keydown", onKey);
    return () => field.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    document.getElementById("composer")?.classList.toggle("thinking", thinking);
  }, [thinking]);

  function clear() {
    const field = fieldRef.current;
    if (!field) return;
    field.value = "";
    autosize(field);
    setText("");
    saveDraft("");
    field.focus();
  }

  function submit() {
    const value = normalizeMemo(fieldRef.current?.value ?? "");
    if (!value) return;
    haptic(6);
    onSubmit(value);
    clear();
  }

  async function ai() {
    const value = normalizeMemo(fieldRef.current?.value ?? "");
    if (!value || thinking) return;
    setThinking(true);
    try {
      if (await onAi(value)) clear();
    } finally {
      setThinking(false);
    }
  }

  const has = text.trim().length > 0;
  if (!actions) return null;
  return createPortal(
    <AnimatePresence initial={false}>
      {has && (
        <motion.button
          key="ai"
          type="button"
          className={`composer-btn ai${thinking ? " busy" : ""}`}
          data-testid="ai-split"
          aria-label="AIでタスクに分解"
          onClick={ai}
          disabled={thinking}
          initial={{ scale: 0.3, opacity: 0, rotate: -40 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          exit={{ scale: 0.3, opacity: 0, rotate: 40 }}
          whileTap={{ scale: 0.86 }}
          transition={{ type: "spring", stiffness: 600, damping: 28 }}
        >
          <motion.span animate={thinking ? { rotate: 360 } : { rotate: 0 }} transition={thinking ? { repeat: Infinity, duration: 1.2, ease: "linear" } : { duration: 0.2 }} style={{ display: "inline-flex" }}>
            <Sparkle size={20} />
          </motion.span>
        </motion.button>
      )}
      {has && (
        <motion.button
          key="send"
          type="button"
          className="composer-btn send"
          data-testid="send"
          aria-label="追加"
          onClick={submit}
          disabled={thinking}
          initial={{ scale: 0.3, opacity: 0, y: 8 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.3, opacity: 0, y: 8 }}
          whileTap={{ scale: 0.86 }}
          transition={{ type: "spring", stiffness: 600, damping: 26 }}
        >
          <ArrowUp size={20} strokeWidth={2.6} />
        </motion.button>
      )}
    </AnimatePresence>,
    actions,
  );
}

function autosize(field: HTMLTextAreaElement) {
  field.style.height = "auto";
  field.style.height = `${Math.min(field.scrollHeight, 150)}px`;
}
