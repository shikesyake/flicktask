import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, type Config, type User } from "../api";
import { googleSignedOut, renderGoogleButton } from "../google";
import { Logout } from "./Icons";
import { Sheet } from "./Sheet";

type Props = {
  open: boolean;
  note: string | null;
  onClose: () => void;
  user: User | null;
  config: Config | null;
  syncing: boolean;
  offline: boolean;
  pending: number;
  onSignedIn: (user: User) => void;
  onSignOut: (deleteAccount: boolean) => void;
};

export function AccountSheet({ open, note, onClose, user, config, syncing, offline, pending, onSignedIn, onSignOut }: Props) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) setConfirmDelete(false);
    if (!open || user || !config?.googleClientId) return;
    let cancelled = false;
    // Wait a frame so the sheet has its width.
    requestAnimationFrame(() => {
      if (cancelled || !buttonRef.current) return;
      renderGoogleButton(buttonRef.current, config.googleClientId!, async (credential) => {
        try {
          setError(null);
          const { user } = await api.google(credential);
          onSignedIn(user);
        } catch {
          setError("ログインに失敗しました");
        }
      }).catch(() => setError("Googleに接続できません"));
    });
    return () => {
      cancelled = true;
    };
  }, [open, user, config, onSignedIn]);

  return (
    <Sheet open={open} onClose={onClose} label="アカウント" testId="account-sheet">
      <div className="sheet-body account">
        {user ? (
          <>
            <div className="account-head">
              {user.picture ? <img className="avatar-lg" src={user.picture} alt="" referrerPolicy="no-referrer" /> : <div className="avatar-lg fallback">{(user.name || user.email).slice(0, 1).toUpperCase()}</div>}
              <div>
                <div className="account-name" data-testid="account-name">
                  {user.name || user.email}
                </div>
                <div className="account-email">{user.email}</div>
              </div>
            </div>
            <div className="sync-line" data-testid="sync-state">
              <span className={`sync-dot${syncing ? " busy" : offline ? " off" : pending ? " wait" : ""}`} />
              {syncing ? "同期中" : offline ? "オフライン" : pending ? `未同期 ${pending}` : "同期済み"}
            </div>
            <div className="sheet-actions">
              <motion.button
                className="pill-btn"
                data-testid="logout"
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  googleSignedOut();
                  onSignOut(false);
                }}
              >
                <Logout size={18} />
                ログアウト
              </motion.button>
              <motion.button
                className="pill-btn danger subtle"
                data-testid="delete-account"
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  googleSignedOut();
                  onSignOut(true);
                }}
              >
                {confirmDelete ? "本当に削除する" : "アカウント削除"}
              </motion.button>
            </div>
          </>
        ) : (
          <div className="signin">
            {note && <p className="signin-note">{note}</p>}
            {config?.googleClientId ? <div ref={buttonRef} className="gsi-slot" data-testid="google-button" /> : <p className="signin-note">Googleログインは未設定です</p>}
            {config?.devLogin && (
              <button
                className="pill-btn"
                data-testid="dev-login"
                onClick={async () => {
                  const { user } = await api.devLogin(localStorage.getItem("ft:dev:email") || "tester@example.com");
                  onSignedIn(user);
                }}
              >
                開発用ログイン
              </button>
            )}
            {error && <p className="signin-error">{error}</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
