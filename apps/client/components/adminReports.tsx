import type { AdminReport } from "../lib/adminReport";
import { consequenceHeading, transcriptLabel } from "../lib/adminReport";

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
          <p className="mt-2 text-sm text-[#304432]">{consequenceHeading(report)} · weight {report.consequence.weight}</p>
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
  onConfirm,
  onAbusive,
  onDismiss,
  deciding,
  decisionError,
  selectedTagIds,
  onToggleTag,
}: {
  report: AdminReport;
  videoUrl: string | null;
  videoError: string;
  onRetry: () => void;
  retrying: boolean;
  retryError: string;
  onConfirm: () => void;
  onAbusive: () => void;
  onDismiss: () => void;
  deciding: boolean;
  decisionError: string;
  selectedTagIds: string[];
  onToggleTag: (id: string) => void;
}) {
  const heading = consequenceHeading(report);
  const until = report.consequence.banned_until ? when(report.consequence.banned_until) : "";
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
        <h2 className="font-serif text-2xl">{heading}</h2>
        <p className="mt-3 text-sm leading-6 text-[#304432]">
          The change was applied when the report was filed.
          {report.consequence.outcome === "warning" && " Warning. They must accept the guidelines again."}
          {report.consequence.outcome === "ban" && ` Banned for 24 hours until ${until}.`}
          {` Weight is ${report.consequence.weight}. Misconduct count is ${report.consequence.misconduct_count}.`}
        </p>
        {report.decision === "open" ? (
          <div className="mt-4 grid gap-3">
            {report.removable_tags.length > 0 && (
              <fieldset className="grid gap-2">
                <legend className="text-sm text-[#304432]">Tags to reverse with this dismiss</legend>
                {report.removable_tags.map((tag) => (
                  <label key={tag.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedTagIds.includes(tag.id)}
                      onChange={() => onToggleTag(tag.id)}
                    />
                    {tag.tag}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="button" className="rounded-xl bg-[#55734d] px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={onConfirm} disabled={deciding}>
                Confirm report
              </button>
              <button type="button" className="rounded-xl border border-[#c9d4c2] px-4 py-2 text-sm font-medium text-[#304432] disabled:opacity-50" onClick={onDismiss} disabled={deciding}>
                Dismiss report
              </button>
              <button type="button" className="rounded-xl border border-[#c9d4c2] px-4 py-2 text-sm font-medium text-[#304432] disabled:opacity-50" onClick={onAbusive} disabled={deciding}>
                Mark abusive
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-[#71816c]">
            {report.decision === "confirmed" && "Confirmed. The weight and misconduct count were left as filed."}
            {report.decision === "dismissed" && "Dismissed. The weight and misconduct count match their pre-report values. The video stays available to admins."}
            {report.decision === "abusive" && "Marked abusive. The reporter's weight was lowered, and a weight already under 20 was left as it was."}
          </p>
        )}
        {report.decision === "open" && (
          <p className="mt-3 text-sm text-[#71816c]">Dismiss closes the report and returns the weight and misconduct count to their pre-report values. Chosen tag removals are reversed. The video stays available. Confirming leaves the weight and misconduct count unchanged.</p>
        )}
        {decisionError && <p role="alert" className="mt-3 text-sm text-red-700">{decisionError}</p>}
      </section>
      <section className="rounded-3xl border border-[#dde5d5] bg-white p-6">
        <h2 className="font-serif text-2xl">Reports from {report.reporter.display_name}</h2>
        <ul className="mt-4 grid gap-3">
          {report.reporter_history.map((item) => (
            <li key={item.id} className="text-sm">
              {item.id === report.id ? (
                <span>{item.subject_display_name} · {when(item.created_at)} · {report.decision}</span>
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
