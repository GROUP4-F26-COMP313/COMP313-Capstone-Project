import type { MisconductEntry } from "../lib/reputationDetails";

const STATUS = {
  open: { label: "Under review", style: "border-[#e8d4a8] bg-[#fff6df] text-[#795e21]", description: "An administrator has not finished reviewing this report." },
  confirmed: { label: "Confirmed", style: "border-[#edcfc6] bg-[#fff0eb] text-[#8a3f30]", description: "An administrator confirmed this report." },
  dismissed: { label: "Dismissed", style: "border-[#cadbc4] bg-[#edf4e9] text-[#365331]", description: "An administrator dismissed this report after review." },
  abusive: { label: "Rejected", style: "border-[#e3d7c6] bg-[#f5f1eb] text-[#6e655c]", description: "An administrator marked this report as abusive." },
};

function actionLabel(action: MisconductEntry["action"]) {
  if (action === "warning") return "Warning issued";
  if (action === "ban") return "24-hour suspension issued";
  if (action === "reputation") return "Reputation adjusted";
  return null;
}

export default function MisconductHistory({ entries }: { entries: MisconductEntry[] }) {
  if (entries.length === 0) return (
    <div className="rounded-3xl border border-dashed border-[#d9cfbf] bg-[#faf7f1] px-6 py-12 text-center">
      <h2 className="font-serif text-2xl">No reports about your account.</h2>
      <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#6e655c]">If a report is filed about you, its review status will appear here.</p>
    </div>
  );
  return <ol aria-label="Your misconduct reports" className="grid gap-4">
    {entries.map(entry => {
      const status = STATUS[entry.status];
      const action = entry.status === "confirmed" ? actionLabel(entry.action) : null;
      return <li key={entry.id} className="rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#8a7a68]">Report received</p>
            <time dateTime={entry.reported_at} className="mt-1 block text-base font-medium text-[#29221d]">{new Date(entry.reported_at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}</time>
          </div>
          <span className={"rounded-full border px-3 py-1 text-xs font-semibold " + status.style}>{status.label}</span>
        </div>
        <p className="mt-4 text-sm leading-6 text-[#6e655c]">{status.description}</p>
        {action ? <p className="mt-3 text-sm font-semibold text-[#473b30]">{action}</p> : null}
        <p className="mt-4 text-xs text-[#8a7a68]">Reference {entry.id.slice(0, 8).toUpperCase()}</p>
      </li>;
    })}
  </ol>;
}
