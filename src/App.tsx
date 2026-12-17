import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Config, type User } from "./api";
import { AccountSheet } from "./components/AccountSheet";
import { Composer } from "./components/Composer";
import { CloudOff, STATUS_ICON, User as UserIcon } from "./components/Icons";
import { Segmented } from "./components/Segmented";
import { Skeleton } from "./components/Skeleton";
import { TaskCard } from "./components/TaskCard";
import { TaskSheet } from "./components/TaskSheet";
import { Toast, type ToastState } from "./components/Toast";
import { STATUSES, STATUS_LABEL, countByStatus, visibleTasks, type Status, type SwipeAction, type Task } from "./logic";
import * as store from "./store";
import { useStore } from "./store";

export function App() {
  const tasks = useStore((s) => s.tasks);
  const user = useStore((s) => s.user);
  const synced = useStore((s) => s.synced);
  const syncing = useStore((s) => s.syncing);
  const offline = useStore((s) => s.offline);
  const pending = useStore((s) => s.pending.length);
  const reduce = useReducedMotion();

  const [tab, setTab] = useState<Status>("todo");
  const [direction, setDirection] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [account, setAccount] = useState<{ open: boolean; note: string | null }>({ open: false, note: null });
  const [config, setConfig] = useState<Config | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [booted, setBooted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    // One frame of the React skeleton, then cross-fade into the content.
    const raf = requestAnimationFrame(() => setBooted(true));
    api.config().then(setConfig, () => setConfig({ googleClientId: null, devLogin: false }));
    void store.verifySession();
    store.startBackgroundSync();
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(tick);
    };
  }, []);

  const ready = booted && synced;
  const counts = useMemo(() => countByStatus(tasks), [tasks]);
  const list = useMemo(() => visibleTasks(tasks, tab), [tasks, tab]);
  const openTask = openId ? (tasks[openId] && !tasks[openId].deleted ? tasks[openId] : null) : null;

  const showToast = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? 4500 : 2600);
  }, []);

  const changeTab = useCallback(
    (next: Status) => {
      setDirection(STATUSES.indexOf(next) >= STATUSES.indexOf(tab) ? 1 : -1);
      setTab(next);
    },
    [tab],
  );

  const deleteWithUndo = useCallback(
    (task: Task) => {
      store.removeTask(task.id);
      showToast("削除しました", () => store.restoreTask(task.id));
    },
    [showToast],
  );

  const onAction = useCallback(
    (task: Task, action: SwipeAction) => {
      if (action.kind === "delete") return deleteWithUndo(task);
      const from = task.status;
      store.setStatus(task.id, action.to);
      showToast(`${STATUS_LABEL[action.to]}へ移動`, () => store.setStatus(task.id, from));
    },
    [deleteWithUndo, showToast],
  );

  const onOpen = useCallback((task: Task) => setOpenId(task.id), []);

  const onSubmit = useCallback(
    (text: string) => {
      store.addTasks([text]);
      if (tab !== "todo") changeTab("todo");
    },
    [tab, changeTab],
  );

  const runAi = useCallback(
    async (text: string, mode: "split" | "breakdown"): Promise<string[] | null> => {
      if (!store.getState().user) {
        setAccount({ open: true, note: "AI機能はログインすると使えます" });
        return null;
      }
      try {
        const { tasks } = await api.aiTasks(text, mode);
        if (!tasks.length) {
          showToast("タスクを見つけられませんでした");
          return null;
        }
        return tasks;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAccount({ open: true, note: "AI機能はログインすると使えます" });
        } else if (err instanceof ApiError && err.status === 429) {
          showToast("今日のAI利用回数の上限です");
        } else {
          showToast("AIに接続できませんでした");
        }
        return null;
      }
    },
    [showToast],
  );

  const onAiSplit = useCallback(
    async (text: string) => {
      const items = await runAi(text, "split");
      if (!items) return false;
      store.addTasks(items);
      if (tab !== "todo") changeTab("todo");
      showToast(`${items.length}件のタスクにしました`);
      return true;
    },
    [runAi, tab, changeTab, showToast],
  );

  const onBreakdown = useCallback(
    async (task: Task) => {
      const items = await runAi(task.text, "breakdown");
      if (!items) return false;
      store.addTasks(items);
      showToast(`${items.length}件に細分化しました`);
      changeTab("todo");
      return true;
    },
    [runAi, changeTab, showToast],
  );

  const onSignedIn = useCallback(
    (u: User) => {
      store.signedIn(u);
      setAccount({ open: false, note: null });
      showToast("ログインしました");
    },
    [showToast],
  );

  const onSignOut = useCallback(
    async (deleteAccount: boolean) => {
      setAccount({ open: false, note: null });
      await store.signOut(deleteAccount);
      showToast(deleteAccount ? "アカウントを削除しました" : "ログアウトしました");
    },
    [showToast],
  );

  const EmptyIcon = STATUS_ICON[tab];

  return (
    <>
      <AnimatePresence>
        {!ready && (
          <motion.div key="sk" className="skeleton-layer" exit={{ opacity: 0, filter: "blur(6px)" }} transition={{ duration: 0.35 }}>
            <Skeleton />
          </motion.div>
        )}
      </AnimatePresence>

      {ready && (
        <motion.div className="app" data-testid="app" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
          <header className="topbar">
            <Segmented value={tab} counts={counts} onChange={changeTab} />
            <motion.button
              className="avatar-btn glass"
              data-testid="account"
              aria-label={user ? "アカウント" : "ログイン"}
              whileTap={{ scale: 0.9 }}
              onClick={() => setAccount({ open: true, note: null })}
            >
              {syncing && <motion.span className="sync-ring" animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: "linear" }} />}
              {user ? (
                user.picture ? (
                  <img src={user.picture} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <span className="avatar-initial">{(user.name || user.email).slice(0, 1).toUpperCase()}</span>
                )
              ) : offline ? (
                <CloudOff size={20} />
              ) : (
                <UserIcon size={20} />
              )}
            </motion.button>
          </header>

          <main className="list-area">
            <LayoutGroup>
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.div
                  key={tab}
                  custom={direction}
                  initial={reduce ? false : { opacity: 0, x: direction * 36 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -36 }}
                  transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  {list.length === 0 ? (
                    <motion.div className="empty" data-testid="empty" aria-label={`${STATUS_LABEL[tab]}はありません`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
                      <motion.div className="empty-icon glass" animate={reduce ? undefined : { y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 3.2, ease: "easeInOut" }}>
                        <EmptyIcon size={30} strokeWidth={1.6} />
                      </motion.div>
                    </motion.div>
                  ) : (
                    <ul className="task-list" data-testid="task-list">
                      <AnimatePresence mode="popLayout" initial={true}>
                        {list.map((t, i) => (
                          <TaskCard key={t.id} task={t} index={i} now={now} onAction={onAction} onOpen={onOpen} />
                        ))}
                      </AnimatePresence>
                    </ul>
                  )}
                </motion.div>
              </AnimatePresence>
            </LayoutGroup>
          </main>
        </motion.div>
      )}

      <Composer onSubmit={onSubmit} onAi={onAiSplit} />

      <TaskSheet
        task={openTask}
        onClose={() => setOpenId(null)}
        onText={store.setText}
        onStatus={(id, s) => store.setStatus(id, s)}
        onDelete={(t) => {
          setOpenId(null);
          deleteWithUndo(t);
        }}
        onBreakdown={onBreakdown}
      />

      <AccountSheet
        open={account.open}
        note={account.note}
        onClose={() => setAccount({ open: false, note: null })}
        user={user}
        config={config}
        syncing={syncing}
        offline={offline}
        pending={pending}
        onSignedIn={onSignedIn}
        onSignOut={onSignOut}
      />

      <Toast toast={toast} onDone={() => setToast(null)} />
    </>
  );
}
