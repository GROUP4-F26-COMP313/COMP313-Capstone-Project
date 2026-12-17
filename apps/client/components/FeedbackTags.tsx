import { TAG_LABELS, type FeedbackTag } from "@/lib/feedbackDraft";
import type { FeedbackTagSummary } from "@/lib/reputationDetails";

export default function FeedbackTags({ tags }: { tags: FeedbackTagSummary[] }) {
  return (
    <section aria-label="Feedback tags" className="border-t border-[#e3d7c6] pt-4">
      <h2 className="text-sm font-semibold">Feedback from past calls</h2>
      <p className="mt-1 text-xs leading-5 text-[#6e655c]">Tags received from other participants.</p>
      {tags.length === 0 ? <p className="mt-3 text-sm text-[#6e655c]">No feedback tags yet.</p> : (
        <div className="mt-3 grid gap-4">
          {(["positive", "negative"] as const).map(sentiment => {
            const items = tags.filter(tag => tag.sentiment === sentiment && tag.count > 0);
            if (!items.length) return null;
            return <div key={sentiment}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6e655c]">{sentiment === "positive" ? "Positive tags" : "Negative tags"}</h3>
              <ul aria-label={sentiment === "positive" ? "Positive tags" : "Negative tags"} className="mt-2 flex flex-wrap gap-2">
                {items.map(item => <li key={item.tag} className={"inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm " + (sentiment === "positive" ? "border-[#cadbc4] bg-[#edf4e9] text-[#365331]" : "border-[#edcfc6] bg-[#fff0eb] text-[#8a3f30]")}>
                  <span>{TAG_LABELS[item.tag as FeedbackTag] ?? item.tag}</span>
                  <span className="rounded-full bg-white/70 px-1.5 text-xs font-semibold" aria-label={item.count + (item.count === 1 ? " review" : " reviews")}>{item.count}</span>
                </li>)}
              </ul>
            </div>;
          })}
        </div>
      )}
    </section>
  );
}
