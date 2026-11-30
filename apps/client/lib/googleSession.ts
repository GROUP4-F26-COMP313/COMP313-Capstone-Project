const ACCOUNT_EMAIL_KEY = "holathere_account_email";
const GOOGLE_SIGN_IN_KEY = "holathere_google_sign_in";
const GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";

export function rememberAccountEmail(email: unknown): void {
  if (typeof email === "string" && email.includes("@")) {
    sessionStorage.setItem(ACCOUNT_EMAIL_KEY, email);
    return;
  }
  sessionStorage.removeItem(ACCOUNT_EMAIL_KEY);
}

export function knownAccountEmail(): string | null {
  return sessionStorage.getItem(ACCOUNT_EMAIL_KEY);
}

export function forgetAccountEmail(): void {
  sessionStorage.removeItem(ACCOUNT_EMAIL_KEY);
}

export function rememberGoogleSignIn(): void {
  sessionStorage.setItem(GOOGLE_SIGN_IN_KEY, "1");
}

export function forgetGoogleSignIn(): void {
  sessionStorage.removeItem(GOOGLE_SIGN_IN_KEY);
}

export function signedInWithGoogle(): boolean {
  return sessionStorage.getItem(GOOGLE_SIGN_IN_KEY) === "1";
}

export async function clearGoogleClientCredential(email: string | null): Promise<void> {
  if (!signedInWithGoogle()) {
    return;
  }
  try {
    await loadGoogleIdentityScript();
    const googleId = window.google?.accounts?.id;
    if (!googleId) {
      return;
    }
    googleId.disableAutoSelect();
    if (!email) {
      return;
    }
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const timer = window.setTimeout(finish, 2000);
      try {
        googleId.revoke(email, () => {
          window.clearTimeout(timer);
          finish();
        });
      } catch {
        window.clearTimeout(timer);
        finish();
      }
    });
  } catch {
    return;
  }
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.id) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const timer = window.setTimeout(finish, 2000);
    const done = () => {
      window.clearTimeout(timer);
      finish();
    };
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", done, { once: true });
      existing.addEventListener("error", done, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = GOOGLE_SCRIPT;
    script.async = true;
    script.onload = done;
    script.onerror = done;
    document.body.appendChild(script);
  });
}
