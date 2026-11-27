import type { AdminReport } from "../lib/adminReport";
import { transcriptLabel } from "../lib/adminReport";

function when(value: string) {
  return `${value.replace("T", " ").slice(0, 16)} UTC`;
}

export function ReportList({ reports }: { reports: AdminReport[] }) {
  if (reports.length === 0) {
    return <p>No video reports yet.</p>;
  }
  return (
    <ul className="grid gap-4">
      {reports.map((report) => (
        <li key={report.id} className="rounded-3xl border border-[#dde5d5] bg-white p-6">
          <a href={`/admin/reports/${report.id}`} className="font-serif text-2xl text-[#304432] hover:underline">
            {report.subject.display_name}
          </a>
          <p className="mt-2 text-sm text-[#71816c]">Reported by {report.reporter.display_name} · {when(report.created_at)}</p>
          <p className="mt-3 text-sm text-[#304432]">{transcriptLabel(report.transcript.status)}</p>
          {report.transcript.status === "ready" && report.transcript.text && (
            <p className="mt-2 text-sm leading-6 text-[#304432]">{report.transcript.text}</p>
          )}
          {report.clip && (
            <p className="mt-3 text-xs uppercase tracking-[0.14em] text-[#849575]">
              Retained clip · {Math.round(report.clip.duration_seconds)}s
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ReportScreen({
  report,
  videoUrl,
  videoError,
  onRetry,
  retrying,
  retryError,
}: {
  report: AdminReport;
  videoUrl: string | null;
  videoError: string;
  onRetry: () => void;
  retrying: boolean;
  retryError: string;
}) {
  return (
    <div className="grid gap-6">
      <section className="rounded-3xl border border-[#dde5d5] bg-white p-6">
        <h2 className="font-serif text-2xl">Retained clip</h2>
        {report.clip ? (
          <>
            <p className="mt-2 text-sm text-[#71816c]">{Math.round(report.clip.duration_seconds)} seconds</p>
            {videoUrl ? (
              <video className="mt-4 w-full rounded-2xl bg-black" src={videoUrl} controls playsInline aria-label={`Retained clip reported against ${report.subject.display_name}`} />
            ) : (
              <p className={`mt-4 text-sm ${videoError ? "text-red-700" : "text-[#71816c]"}`} role={videoError ? "alert" : undefined}>{videoError || "Opening the clip…"}</p>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-[#71816c]">This report has no retained clip.</p>
        )}
      </section>
      <section className="rounded-3xl border border-[#dde5d5] bg-white p-6">
        <h2 className="font-serif text-2xl">Transcript</h2>
        {report.transcript.status === "ready" && <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{report.transcript.text}</p>}
        {report.transcript.status === "pending" && <p className="mt-3 text-sm text-[#71816c]">The transcript is not ready yet. The video stays available.</p>}
        {report.transcript.status === "failed" && (
          <>
            <p role="alert" className="mt-3 text-sm text-red-700">Transcription failed. The video stays available.</p>
            <button type="button" className="mt-4 rounded-xl bg-[#55734d] px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={onRetry} disabled={retrying}>
              {retrying ? "Retrying…" : "Retry transcription"}
            </button>
          </>
        )}
        {retryError && <p role="alert" className="mt-3 text-sm text-red-700">{retryError}</p>}
      </section>
      <section className="rounded-3xl border border-[#dde5d5] bg-white p-6">
        <h2 className="font-serif text-2xl">Reports from {report.reporter.display_name}</h2>
        <ul className="mt-4 grid gap-3">
          {report.reporter_history.map((item) => (
            <li key={item.id} className="text-sm">
              {item.id === report.id ? (
                <span>{item.subject_display_name} · {when(item.created_at)} · open</span>
              ) : (
                <a href={`/admin/reports/${item.id}`} className="text-[#627d55] hover:underline">
                  {item.subject_display_name} · {when(item.created_at)}
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
