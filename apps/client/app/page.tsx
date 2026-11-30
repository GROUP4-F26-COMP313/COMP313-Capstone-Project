"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loginIdentifierError } from "@/lib/accountRules";
import { forgetGoogleSignIn, loadGoogleIdentityScript, rememberAccountEmail, rememberGoogleSignIn } from "@/lib/googleSession";

const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
let googleSignInInitialized = false;

export default function SignInPage() {
  const router = useRouter();
  const buttonRef = useRef<HTMLDivElement>(null);
  const onGoogleCredential = useRef<(credential: string) => void>(() => {});
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let ignore = false;
    fetch("/api/profile", { credentials: "include" })
      .then((response) => {
        if (!ignore && response.ok) {
          router.replace("/dashboard");
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [router]);

  onGoogleCredential.current = (credential) => {
    void (async () => {
      setError("");
      const result = await fetch("/api/session/google", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential }),
      });
      if (!result.ok) {
        setError("Google sign-in was rejected. Try again.");
        return;
      }
      const body = (await result.json().catch(() => null)) as {
        user?: { email?: unknown };
      } | null;
      rememberAccountEmail(body?.user?.email);
      rememberGoogleSignIn();
      router.replace("/dashboard");
    })();
  };

  useEffect(() => {
    const container = buttonRef.current;
    if (!clientId || !container) {
      return undefined;
    }
    let cancelled = false;
    void loadGoogleIdentityScript().then(() => {
      if (cancelled) {
        return;
      }
      const googleId = window.google?.accounts?.id;
      if (!googleId) {
        setError("The Google sign-in script did not load.");
        return;
      }
      if (!googleSignInInitialized) {
        googleId.initialize({
          client_id: clientId,
          callback: (response) => onGoogleCredential.current(response.credential),
        });
        googleSignInInitialized = true;
      }
      container.replaceChildren();
      googleId.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "pill",
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failure = loginIdentifierError(identifier);
    if (failure) {
      setError(failure);
      return;
    }
    setError("");
    setPending(true);
    try {
      const result = await fetch("/api/session/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const body = (await result.json().catch(() => null)) as {
        message?: string;
        user?: { email?: unknown };
      } | null;
      if (!result.ok) {
        setError(body?.message || "Email, username, or password is incorrect.");
        return;
      }
      rememberAccountEmail(body?.user?.email);
      forgetGoogleSignIn();
      router.replace("/dashboard");
    } catch {
      setError("Email, username, or password is incorrect.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <div className="mb-6">
        <a href="/" className="font-serif text-3xl tracking-tight no-underline">
          HolaThere
        </a>
      </div>
      <section className="grid gap-5 rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-6 shadow-[0_18px_50px_rgba(58,36,16,0.08)]">
        <div>
          <h1 className="mb-2 font-serif text-4xl font-medium tracking-tight">Sign in</h1>
          <p className="leading-relaxed text-[#6e655c]">
            Use your email or username. Google is another way in, using the Gmail address on that
            account.
          </p>
        </div>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div>
            <label className="mb-2 block text-sm font-semibold" htmlFor="identifier">
              Email or username
            </label>
            <input
              id="identifier"
              className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          <div>
            <button
              className="rounded-full bg-[#c4512c] px-4 py-2 text-[#fff8f4] disabled:opacity-50"
              type="submit"
              disabled={pending}
            >
              {pending ? "Signing in…" : "Log in"}
            </button>
          </div>
        </form>
        <div className="grid gap-3 border-t border-[#e3d7c6] pt-5">
          <p className="text-sm font-semibold">Or continue with Google</p>
          {clientId ? (
            <div className="min-h-11" ref={buttonRef} />
          ) : (
            <p className="rounded-xl bg-[#f7f1e6] px-3 py-3 leading-snug">
              Set NEXT_PUBLIC_GOOGLE_CLIENT_ID in the repository root .env to show the Google button.
            </p>
          )}
        </div>
        {error ? (
          <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
            {error}
          </p>
        ) : null}
        <p className="text-[#6e655c]">
          Need an account?{" "}
          <a className="font-semibold text-[#c4512c]" href="/signup">
            Sign up
          </a>
        </p>
      </section>
    </main>
  );
}
