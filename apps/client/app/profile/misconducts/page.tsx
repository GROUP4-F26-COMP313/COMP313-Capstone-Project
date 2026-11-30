"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import DashboardIcon from "@/components/DashboardIcon";
import MisconductHistory from "@/components/MisconductHistory";
import { fetchMisconductHistory, type MisconductPage } from "@/lib/reputationDetails";

export default function MisconductHistoryPage() {
  const router = useRouter();
  const [history, setHistory] = useState<MisconductPage | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const moreRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchMisconductHistory(null, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      if (page === null) { router.replace("/"); return; }
      setHistory(page);
    }).catch(() => {
      if (!controller.signal.aborted) setError("We couldn’t load your conduct history. Please try again.");
    });
    return () => {
      controller.abort();
      moreRequest.current?.abort();
      // Activity may retain a hidden page; never retain its private records.
      setHistory(null);
      setLoadingMore(false);
      setError("");
    };
  }, [router, attempt]);

  function refresh() { setHistory(null); setError(""); setAttempt(value => value + 1); }

  async function loadMore() {
    if (loadingMore || !history?.next_cursor) return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true); setError("");
    try {
      const page = await fetchMisconductHistory(history.next_cursor, controller.signal);
      if (controller.signal.aborted) return;
      if (page === null) { setHistory(null); router.replace("/"); return; }
      setHistory(current => current ? { misconducts: [...current.misconducts, ...page.misconducts], next_cursor: page.next_cursor } : page);
    } catch {
      if (!controller.signal.aborted) setError("We couldn’t load older reports. Please try again.");
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
      if (moreRequest.current === controller) moreRequest.current = null;
    }
  }

  return <main className="mx-auto min-h-screen w-full max-w-3xl px-5 py-9 text-[#29221d] sm:py-12">
    <nav aria-label="Account navigation" className="mb-10 flex flex-wrap items-center justify-between gap-4">
      <Link href="/dashboard" className="font-serif text-2xl no-underline">hola<span className="text-[#9a5339]">there.</span></Link>
      <Link href="/profile" className="rounded-full border border-[#e3d7c6] px-4 py-2 text-sm no-underline">Back to profile</Link>
    </nav>
    <header className="mb-7">
      <span className="inline-flex items-center gap-2 rounded-full border border-[#d5dfcd] bg-[#eef3e9] px-3 py-1.5 text-xs font-medium text-[#486240]"><DashboardIcon name="shield" size={14} />Private to your account</span>
      <h1 className="mt-5 font-serif text-4xl tracking-tight sm:text-5xl">Your conduct history</h1>
      <p className="mt-4 max-w-xl text-sm leading-7 text-[#6e655c]">Reports about your account and their review status. An open report is awaiting review and does not mean misconduct has been confirmed.</p>
    </header>
    <section aria-label="Conduct history" aria-busy={!history && !error}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#e3d7c6] pb-4">
        <h2 className="text-sm font-semibold">Reports about you</h2>
        <button type="button" disabled={!history || loadingMore} onClick={refresh} className="text-sm font-medium text-[#8a4b35] underline underline-offset-4 disabled:opacity-40">Refresh</button>
      </div>
      {!history && !error ? <p role="status" className="py-10 text-sm text-[#6e655c]">Loading your history…</p> : null}
      {history ? <MisconductHistory entries={history.misconducts} /> : null}
      {error ? <div className="mt-5 rounded-2xl border border-[#edcfc6] bg-[#fff0eb] p-4"><p role="alert" className="text-sm text-[#8a3f30]">{error}</p>{!history ? <button type="button" onClick={refresh} className="mt-3 text-sm font-semibold underline">Try again</button> : null}</div> : null}
      {history?.next_cursor ? <button type="button" disabled={loadingMore} onClick={() => { void loadMore(); }} className="mt-6 w-full rounded-full border border-[#d9cfbf] bg-[#fffdf8] px-5 py-3 text-sm font-semibold disabled:opacity-50">{loadingMore ? "Loading older reports…" : "Load older reports"}</button> : null}
      <p className="mt-7 border-t border-[#e3d7c6] pt-5 text-xs leading-6 text-[#8a7a68]">This history is visible only to your signed-in account. Administrators retain access for moderation. Reporter identities and recordings are not shown here.</p>
    </section>
  </main>;
}
