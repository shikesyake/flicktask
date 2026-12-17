/** Minimal loader for Google Identity Services (the "Sign in with Google" button). */
type CredentialResponse = { credential: string };
type GoogleId = {
  initialize(options: {
    client_id: string;
    callback: (res: CredentialResponse) => void;
    ux_mode?: "popup" | "redirect";
    use_fedcm_for_button?: boolean;
    auto_select?: boolean;
  }): void;
  renderButton(el: HTMLElement, options: Record<string, unknown>): void;
  disableAutoSelect(): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<GoogleId> | undefined;

export function loadGoogle(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve(window.google.accounts.id);
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("gsi missing")));
    s.onerror = () => {
      loading = undefined;
      reject(new Error("gsi failed to load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

let initializedFor: string | undefined;
let onCredential: ((credential: string) => void) | undefined;

export async function renderGoogleButton(el: HTMLElement, clientId: string, callback: (credential: string) => void) {
  const id = await loadGoogle();
  onCredential = callback;
  if (initializedFor !== clientId) {
    id.initialize({
      client_id: clientId,
      callback: (res) => onCredential?.(res.credential),
      ux_mode: "popup",
      use_fedcm_for_button: true,
    });
    initializedFor = clientId;
  }
  el.replaceChildren();
  id.renderButton(el, {
    type: "standard",
    theme: "outline",
    size: "large",
    shape: "pill",
    text: "signin_with",
    logo_alignment: "left",
    locale: "ja",
    width: Math.min(320, el.clientWidth || 320),
  });
}

export function googleSignedOut() {
  window.google?.accounts?.id?.disableAutoSelect();
}
