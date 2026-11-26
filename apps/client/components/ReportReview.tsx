"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminReport } from "../lib/adminReport";
import { ReportScreen } from "./adminReports";

export default function ReportReview({ report }: { report: AdminReport }) {
  const router = useRouter();
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");

  const hasClip = report.clip !== null;

  useEffect(() => {
    if (!hasClip) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/admin/reports/${encodeURIComponent(report.id)}/video`, {
          credentials: "include",
          cache: "no-store",
        });
        const body = await response.json().catch(() => null) as { url?: string; message?: string } | null;
        if (cancelled) return;
        if (!response.ok || !body?.url) {
          setVideoError(response.status === 403
            ? "This clip is only available to an administrator."
            : body?.message || "The clip could not be opened.");
          return;
        }
        setVideoUrl(body.url);
      } catch {
        if (!cancelled) setVideoError("The clip could not be opened.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [report.id, hasClip]);

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    setRetryError("");
    try {
      const response = await fetch(`/api/admin/reports/${encodeURIComponent(report.id)}/transcript`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        setRetryError("Transcription failed. The video stays available.");
        return;
      }
      router.refresh();
    } catch {
      setRetryError("Transcription failed. The video stays available.");
    } finally {
      setRetrying(false);
    }
  }

  return (
    <ReportScreen
      report={report}
      videoUrl={videoUrl}
      videoError={videoError}
      onRetry={() => { void retry(); }}
      retrying={retrying}
      retryError={retryError}
    />
  );
}
