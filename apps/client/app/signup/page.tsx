"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { passwordError } from "@/lib/accountRules";
import { forgetGoogleSignIn, rememberAccountEmail } from "@/lib/googleSession";

export default function SignUpPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failure = passwordError(password);
    if (failure) {
      setError(failure);
      return;
    }
    setError("");
    setPending(true);
    try {
      const result = await fetch("/api/session/signup", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, username, password }),
      });
      const body = (await result.json().catch(() => null)) as {
        message?: string;
        user?: { email?: unknown };
      } | null;
      if (!result.ok) {
        setError(body?.message || "Account could not be created.");
        return;
      }
      rememberAccountEmail(body?.user?.email);
      forgetGoogleSignIn();
      router.push("/profile");
    } catch {
      setError("Account could not be created.");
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
          <h1 className="mb-2 font-serif text-4xl font-medium tracking-tight">Create an account</h1>
          <p className="leading-relaxed text-[#6e655c]">
            Your username is the name other learners see. One email is one account.
          </p>
        </div>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div>
            <label className="mb-2 block text-sm font-semibold" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
            />
            <p className="mt-1 text-sm text-[#6e655c]">
              1 to 32 characters. Start with a letter. Letters, digits, and underscores only.
            </p>
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <ul className="mt-2 grid gap-1 text-sm text-[#6e655c]">
              <li>At least 12 characters</li>
              <li>One digit</li>
              <li>One uppercase letter</li>
              <li>One lowercase letter</li>
              <li>One character that is not a letter or digit</li>
            </ul>
          </div>
          {error ? (
            <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
              {error}
            </p>
          ) : null}
          <div>
            <button
              className="rounded-full bg-[#c4512c] px-4 py-2 text-[#fff8f4] disabled:opacity-50"
              type="submit"
              disabled={pending}
            >
              {pending ? "Creating account…" : "Sign up"}
            </button>
          </div>
        </form>
        <p className="text-[#6e655c]">
          Already have an account?{" "}
          <a className="font-semibold text-[#c4512c]" href="/">
            Sign in
          </a>
        </p>
      </section>
    </main>
  );
}
