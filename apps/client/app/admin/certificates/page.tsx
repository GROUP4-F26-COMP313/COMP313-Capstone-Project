import Link from "next/link";
import { cookies } from "next/headers";
import { readSuggestion, sourceLink, type CefrSuggestion } from "@/lib/cefrSuggestion";
import ReviewActions from "./ReviewActions";

interface CertificateSubmission {
  id: string;
  user_id: string;
  proficient_language_id: string;
  exam: string;
  original_filename: string;
  status: "pending" | "approved" | "rejected";
  admin_cefr: string | null;
  username: string | null;
  display_name: string;
  email: string | null;
  language: string;
  scores: unknown;
  module_result: unknown;
  rejection_reason: string | null;
}

const EXAM_LABELS: Record<string, string> = {
  ielts_overall: "IELTS Overall",
  celpip_general: "CELPIP General",
  toefl_ibt_0_120: "TOEFL iBT (0–120)",
  toefl_ibt_1_6: "TOEFL iBT (1–6)",
  tef_canada: "TEF Canada",
  tcf_canada: "TCF Canada",
};

function prettyLanguage(value: string) {
  const labels: Record<string, string> = {
    en: "English",
    fr: "French",
  };
  return labels[value.toLowerCase()] ?? value;
}

function formattedScore(value: unknown): string {
  if (typeof value === "number" || typeof value === "string") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const item = value as Record<string, unknown>;
    const score = item.score;
    const cefr = item.cefr;
    if (typeof score === "number" && typeof cefr === "string") return `${score} · ${cefr}`;
    if (typeof score === "number") return String(score);
  }
  return "—";
}

function ScoreSummary({ scores }: { scores: unknown }) {
  if (!scores || typeof scores !== "object" || Array.isArray(scores)) {
    return <p className="text-sm text-[#71816c]">Scores unavailable</p>;
  }

  const record = scores as Record<string, unknown>;
  const skills = ["listening", "reading", "writing", "speaking"] as const;
  const hasSkills = skills.some((skill) => skill in record);
  const entries = hasSkills
    ? skills.map((skill) => ({ key: skill, value: record[skill] }))
    : Object.entries(record).map(([key, value]) => ({ key, value }));

  if (!entries.length) return <p className="text-sm text-[#71816c]">No scores available</p>;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {entries.map(({ key, value }) => (
        <div key={key} className="min-w-0 rounded-xl bg-[#f8f8f2] px-3 py-3">
          <p className="text-xs capitalize text-[#71816c]">{key.replaceAll("_", " ")}</p>
          <p className="mt-1 break-words font-semibold text-[#304432]">{formattedScore(value)}</p>
        </div>
      ))}
    </div>
  );
}

// What the CEFR module proposed at upload. It only guides the admin's choice.
function SuggestionSummary({ suggestion }: { suggestion: CefrSuggestion }) {
  const link = sourceLink(suggestion.source);
  return (
    <div className="rounded-xl border border-[#dde5d5] bg-[#f4f8ef] px-4 py-3 text-sm">
      <p className="text-[#71816c]">Suggested CEFR</p>
      {suggestion.kind === "proposed" && (
        <p className="mt-1 font-serif text-2xl text-[#304432]">{suggestion.level}</p>
      )}
      {suggestion.kind === "borderline" && (
        <p className="mt-1 text-[#304432]">
          <span className="font-serif text-2xl">{suggestion.choices.join(" or ")}</span>
          <span className="ml-2 text-xs text-[#71816c]">Borderline score. Choose one.</span>
        </p>
      )}
      {suggestion.kind === "skills" && (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {suggestion.skills.map(({ skill, level }) => (
              <p key={skill} className="rounded-lg bg-white px-3 py-2">
                <span className="block text-xs capitalize text-[#71816c]">{skill}</span>
                <span className="font-semibold text-[#304432]">{level ?? "Not mapped"}</span>
              </p>
            ))}
          </div>
          <p className="mt-2 text-xs text-[#71816c]">One level per skill. The module does not pick an overall level.</p>
        </>
      )}
      {suggestion.kind === "none" && (
        <p className="mt-1 text-[#304432]">No suggestion for this score. Choose a level.</p>
      )}
      {suggestion.kind !== "none" && suggestion.source && (
        <p className="mt-2 text-xs text-[#71816c]">
          Source:{" "}
          {link ? (
            <a href={link} target="_blank" rel="noopener noreferrer" className="text-[#627d55] underline">
              official score chart
            </a>
          ) : (
            suggestion.source
          )}
        </p>
      )}
    </div>
  );
}

export default async function CertificatesPage() {
  const cookieStore = await cookies();
  const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";

  const response = await fetch(`${apiUrl}/admin/certificates`, {
    headers: { Cookie: cookieStore.toString() },
    cache: "no-store",
  });

  if (!response.ok) throw new Error("Unable to load certificate submissions.");

  const certificates = (await response.json()) as CertificateSubmission[];
  const statuses = [
    { label: "Pending", count: certificates.filter((c) => c.status === "pending").length },
    { label: "Approved", count: certificates.filter((c) => c.status === "approved").length },
    { label: "Rejected", count: certificates.filter((c) => c.status === "rejected").length },
  ];

  return (
    <main className="min-h-screen bg-[#f8f8f2] px-5 py-10 text-[#304432]">
      <div className="mx-auto max-w-6xl">
        <Link href="/admin" className="text-sm text-[#627d55] hover:underline">
          ← Back to Admin Dashboard
        </Link>

        <header className="my-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">HolaThere Administration</p>
          <h1 className="font-serif text-4xl md:text-5xl">Certificate Management</h1>
          <p className="mt-4 text-sm text-[#71816c]">Review language certificates submitted by the community.</p>
        </header>



        <section className="mb-8 grid gap-4 sm:grid-cols-3">
          {statuses.map((status) => {
            const approved = status.label === "Approved";
            const rejected = status.label === "Rejected";

            const content = (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{status.label}</p>
                  {approved || rejected ? (
                    <span aria-hidden="true" className="text-lg">
                      ↗
                    </span>
                  ) : (
                    <span aria-hidden="true" className="text-lg">
                      ◷
                    </span>
                  )}
                </div>
                <p
                  className={`mt-3 font-serif text-3xl ${
                    approved || rejected
                      ? "underline decoration-2 underline-offset-8"
                      : ""
                  }`}
                >
                  {status.count}
               </p>
                <p className="mt-2 text-xs">
                  {approved
                    ? "View approved records"
                    : rejected
                      ? "View rejected records"
                      : "Awaiting review"}
                </p>
              </>
            );

            if (!approved && !rejected) {
              return (
                <div
                  key={status.label}
                  className="rounded-2xl border border-[#dde5d5] bg-white p-6 text-[#71816c]"
                >
                  {content}
                </div>
              );
            }

            return (
              <Link
                key={status.label}
                href={`/admin/certificates/${approved ? "approved" : "rejected"}`}
                className={`block rounded-2xl border p-6 transition duration-200 hover:-translate-y-1 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#627d55] ${
                  approved
                    ? "border-[#c8dac1] bg-[#eaf1e5] text-[#405d39] hover:bg-[#e1ecd9]"
                    : "border-[#e7c9c3] bg-[#fbefec] text-[#8d4036] hover:bg-[#f7e5e0]"
                }`}
              >
                {content}
              </Link>
            );
          })}
        </section>



        <section className="rounded-3xl border border-[#dde5d5] bg-white p-5 sm:p-7 md:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-2xl">Certificate Submissions</h2>
            <span className="text-sm text-[#71816c]">{certificates.length} total</span>
          </div>

          {certificates.length === 0 ? (
            <p className="py-12 text-center text-[#71816c]">No certificate submissions yet.</p>
          ) : (
            <div className="space-y-5">
              {certificates.map((certificate) => (
                <article key={certificate.id} className="overflow-hidden rounded-2xl border border-[#dde5d5] bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#edf0e8] bg-[#fbfcf8] px-5 py-5 sm:px-6">
                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-medium uppercase tracking-wider text-[#71816c]">
                        {prettyLanguage(certificate.language)} · {EXAM_LABELS[certificate.exam] ?? certificate.exam}
                      </p>
                      <h3 className="break-all font-serif text-xl">{certificate.original_filename || "Unnamed certificate"}</h3>
                      <p className="mt-1 text-sm text-[#71816c]">
                        Submitted by <span className="font-medium text-[#304432]">{certificate.username || certificate.display_name || "Unknown learner"}</span>
                      </p>
                      {certificate.email && <p className="mt-0.5 break-all text-xs text-[#71816c]">{certificate.email}</p>}
                    </div>
                    <span className="rounded-full border border-[#dde5d5] bg-white px-3 py-1 text-xs font-medium capitalize text-[#526e49]">
                      {certificate.status}
                    </span>
                  </div>

                  <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(270px,340px)] lg:gap-8">
                    <div className="min-w-0 space-y-5">
                      <div>
                        <h4 className="mb-3 text-sm font-semibold">Submitted scores</h4>
                        <ScoreSummary scores={certificate.scores} />
                      </div>
                      <SuggestionSummary suggestion={readSuggestion(certificate.module_result)} />
                      <div className="rounded-xl border border-[#edf0e8] px-4 py-3 text-sm">
                        <span className="text-[#71816c]">Approved CEFR: </span>
                        <span className="font-semibold">{certificate.admin_cefr ?? "Not assigned"}</span>
                      </div>
                      {certificate.rejection_reason && (
                        <p className="rounded-xl bg-[#fcf4f1] px-4 py-3 text-sm text-[#8d2c2c]">
                          <strong>Rejection reason:</strong> {certificate.rejection_reason}
                        </p>
                      )}
                      <p className="text-xs leading-relaxed text-[#71816c]">
                        Certificate file content is not retained in this iteration. Review decisions are based on submitted information.
                      </p>
                    </div>

                    <div className="min-w-0 border-t border-[#edf0e8] pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                      <h4 className="mb-3 text-sm font-semibold">Admin review</h4>
                      <ReviewActions
                        id={certificate.id}
                        status={certificate.status}
                        suggestion={readSuggestion(certificate.module_result)}
                      />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export const instant = false;