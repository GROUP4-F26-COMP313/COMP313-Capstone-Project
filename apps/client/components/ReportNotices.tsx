"use client";

import { useCallback, useEffect, useState } from "react";

export type ReportNoticeOutcome = "dismissed" | "warned" | "banned";

export interface ReportNoticeItem {
  id: string;
  report_id: string;
  outcome: ReportNoticeOutcome;
  created_at: string;
}

export function reportNoticeText(outcome: ReportNoticeOutcome) {
  if (outcome === "dismissed") return "An admin dismissed your report.";
  if (outcome === "warned") return "An admin warned the person you reported.";
  return "An admin banned the person you reported for 24 hours.";
}

export function ReportNoticeList({
  notices,
  onRead,
  pendingId,
  error,
}: {
  notices: ReportNoticeItem[];
  onRead: (id: string) => void;
  pendingId: string | null;
  error: string;
}) {
  if (notices.length === 0) return null;
  return (
    <section aria-label="Report updates" className="border-b border-[#e3d7c6] bg-[#fff8ee] px-4 py-3 text-[#1c1915]">
      <ul className="mx-auto grid max-w-3xl gap-3">
        {notices.map((notice) => (
          <li key={notice.id} className="flex flex-wrap items-center justify-between gap-3">
            <p>{reportNoticeText(notice.outcome)}</p>
            <button
              type="button"
              className="rounded-full border border-[#e3d7c6] bg-white px-4 py-2 text-sm disabled:opacity-50"
              onClick={() => onRead(notice.id)}
              disabled={pendingId === notice.id}
            >
              Got it
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mx-auto mt-2 max-w-3xl text-sm text-red-700">{error}</p>}
    </section>
  );
}

export default function ReportNotices() {
  const [notices, setNotices] = useState<ReportNoticeItem[]>([]);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/report-notices", { credentials: "include", cache: "no-store", signal });
      if (signal?.aborted || response.status === 401) return;
      if (!response.ok) return;
      const body = await response.json() as { notices?: ReportNoticeItem[] };
      if (!signal?.aborted) setNotices(Array.isArray(body.notices) ? body.notices : []);
    } catch {
      // A missed refresh leaves the last in-app list in place. There is no email or push.
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    function onVisible() {
      if (document.visibilityState === "visible") void load(controller.signal);
    }
    document.addEventListener("visibilitychange", onVisible);
    const refresh = window.setInterval(() => { void load(controller.signal); }, 20_000);
    return () => {
      controller.abort();
      window.clearInterval(refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  async function read(id: string) {
    setPendingId(id);
    setError("");
    try {
      const response = await fetch(`/api/report-notices/${encodeURIComponent(id)}/read`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("That update could not be cleared.");
      setNotices((current) => current.filter((notice) => notice.id !== id));
    } catch {
      setError("That update could not be cleared.");
    } finally {
      setPendingId(null);
    }
  }

  return <ReportNoticeList notices={notices} onRead={(id) => { void read(id); }} pendingId={pendingId} error={error} />;
}
