"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { EditableProfile } from "@/lib/languages";

const LEVELS: [string, string, string][] = [
  ["A1", "Beginner", "Familiar everyday words and very basic phrases."],
  ["A2", "Elementary", "Simple, routine exchanges about familiar topics."],
  ["B1", "Intermediate", "Most everyday situations, experiences and opinions."],
  ["B2", "Upper intermediate", "Fluent, spontaneous interaction on a wide range of topics."],
  ["C1", "Advanced", "Fluent and precise expression, including complex subjects."],
  ["C2", "Proficient", "Near-native understanding and precision."],
];

export default function GuidelinesPage() {
  const router = useRouter();
  const [version, setVersion] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/profile", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (!response.ok) throw new Error("unavailable");
        const body = (await response.json()) as EditableProfile;
        if (body.guidelines_accepted) {
          router.replace("/dashboard");
          return;
        }
        setVersion(body.guidelines_version ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load the guidelines.");
      });
    return () => controller.abort();
  }, [router]);

  async function accept() {
    if (version === null) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/guidelines/accept", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (response.status === 204) {
        router.replace("/dashboard");
        return;
      }
      setError(
        response.status === 409
          ? "These guidelines were updated. Reload the page and try again."
          : "Could not save your acceptance. Please try again.",
      );
    } catch {
      setError("Could not save your acceptance. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function refuse() {
    setPending(true);
    try {
      await fetch("/api/session/logout", { method: "POST", credentials: "include" });
    } catch {
      // Leave the page even if sign-out fails.
    }
    router.replace("/");
  }

  return (
    <main className="mx-auto grid w-full max-w-2xl gap-10 px-6 py-16 font-normal leading-relaxed">
      <header className="grid gap-4">
        <Link href="/" className="font-serif text-2xl font-normal">
          HolaThere
        </Link>
        <div className="grid gap-2">
          <h1 className="font-serif text-4xl font-normal">Community Guidelines</h1>
          {version !== null && (
            <p className="text-xs uppercase tracking-widest opacity-60">Version {version}</p>
          )}
        </div>
        <p className="opacity-80">
          HolaThere connects language learners for live, one-to-one conversation practice. These
          guidelines set out the standards we expect from every member, how language levels are
          described, and how calls are handled.
        </p>
      </header>

      <section className="grid gap-3 border-t border-[#e3d7c6] pt-6">
        <p className="text-xs uppercase tracking-widest opacity-60">01</p>
        <h2 className="font-serif text-2xl font-normal">Respectful conduct</h2>
        <p className="opacity-80">
          All members are expected to treat one another with courtesy and respect. The following
          are not permitted:
        </p>
        <ul className="grid list-disc gap-1 pl-5 opacity-80">
          <li>Harassment, bullying, threats or intimidation.</li>
          <li>Hate speech or discriminatory language.</li>
          <li>Sexual, abusive or otherwise inappropriate content or behaviour.</li>
          <li>Misrepresenting your identity or your language level.</li>
        </ul>
        <p className="opacity-80">
          Breaches may result in a warning or a temporary suspension of your account.
        </p>
      </section>

      <section className="grid gap-3 border-t border-[#e3d7c6] pt-6">
        <p className="text-xs uppercase tracking-widest opacity-60">02</p>
        <h2 className="font-serif text-2xl font-normal">Language levels</h2>
        <p className="opacity-80">
          Your profile describes your proficiency using the Common European Framework of
          Reference (CEFR), from A1 to C2. Please select the level that honestly reflects your
          ability. A level confirmed through a submitted certificate is shown as verified.
        </p>
        <dl className="grid gap-2 pt-1">
          {LEVELS.map(([level, name, meaning]) => (
            <div
              key={level}
              className="grid grid-cols-[2.5rem_9.5rem_1fr] items-baseline gap-3 text-sm"
            >
              <dt className="tracking-widest opacity-60">{level}</dt>
              <dd>{name}</dd>
              <dd className="opacity-70">{meaning}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-3 border-t border-[#e3d7c6] pt-6">
        <p className="text-xs uppercase tracking-widest opacity-60">03</p>
        <h2 className="font-serif text-2xl font-normal">Call recording and privacy</h2>
        <p className="opacity-80">To help keep conversations safe, calls are handled as follows:</p>
        <ul className="grid list-disc gap-1 pl-5 opacity-80">
          <li>The most recent minute of each call is held in a temporary buffer.</li>
          <li>
            When a call ends, the buffer is deleted automatically, unless a misconduct report
            has been filed.
          </li>
          <li>
            If a misconduct report is filed, the buffered recording is kept. Administrators may
            view the kept recording and its transcript for review.
          </li>
          <li>A kept recording is sent to a transcription service to produce the transcript.</li>
        </ul>
      </section>

      <section className="grid gap-5 border-t border-[#e3d7c6] pt-6">
        <p className="opacity-80">
          By selecting I accept, you confirm that you have read, understood and agree to follow
          these guidelines. If you do not agree, select I refuse and you will be signed out.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={accept}
            disabled={pending || version === null}
            className="rounded-full border border-[#e3d7c6] bg-white px-8 py-2.5 text-sm font-normal tracking-wide text-black transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            I accept
          </button>
          <button
            type="button"
            onClick={refuse}
            disabled={pending}
            className="rounded-full bg-red-600 px-8 py-2.5 text-sm font-normal tracking-wide text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            I refuse
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
