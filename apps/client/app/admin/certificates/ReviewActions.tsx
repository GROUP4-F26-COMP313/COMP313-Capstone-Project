
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { defaultLevel, suggestedLevels, type CefrSuggestion } from "@/lib/cefrSuggestion";

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

type Decision = "approved" | "rejected";

export default function ReviewActions({
  id,
  status,
  suggestion,
}: {
  id: string;
  status: string;
  suggestion: CefrSuggestion;
}) {
  const router = useRouter();

  // Start on the module's level when it proposed exactly one; otherwise the
  // admin has to pick before approving.
  const [cefr, setCefr] = useState<(typeof CEFR)[number] | "">(defaultLevel(suggestion) ?? "");
  const suggested = suggestedLevels(suggestion);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDecision, setConfirmDecision] =
    useState<Decision | null>(null);

  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirmDecision) return;

    cancelButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        setConfirmDecision(null);
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [confirmDecision, busy]);

  async function review(decision: Decision) {
    if (busy) return;

    setBusy(true);
    setError("");

    try {
      const response = await fetch(
        `/api/admin/certificates/${id}/review`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            decision,
            cefr: decision === "approved" ? cefr : undefined,
            reason: decision === "rejected" ? reason : undefined,
          }),
        }
      );

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || "Review failed.");
      }

      setConfirmDecision(null);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Review failed."
      );
      setConfirmDecision(null);
    } finally {
      setBusy(false);
    }
  }

  if (status !== "pending") {
    return (
      <p className="rounded-xl bg-[#f8f8f2] px-4 py-3 text-sm text-[#71816c]">
        Review completed
      </p>
    );
  }

  return (
    <>
      <div className="space-y-4">
        <div className="space-y-2">
          <label
            htmlFor={`cefr-${id}`}
            className="block text-xs font-medium text-[#52634d]"
          >
            CEFR level for approval
          </label>

          <select
            id={`cefr-${id}`}
            value={cefr}
            onChange={(event) =>
              setCefr(
                event.target.value as (typeof CEFR)[number]
              )
            }
            disabled={busy}
            className="w-full rounded-xl border border-[#dde5d5] bg-white px-3 py-2.5 text-sm text-[#304432] focus:border-[#627d55] focus:outline-none focus:ring-2 focus:ring-[#627d55]/20"
          >
            {cefr === "" && (
              <option value="" disabled>
                Choose a level
              </option>
            )}
            {CEFR.map((level) => (
              <option key={level} value={level}>
                {suggested.includes(level) ? `${level} (suggested)` : level}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busy || cefr === ""}
            onClick={() => {
              setError("");
              setConfirmDecision("approved");
            }}
            className="w-full rounded-xl bg-[#627d55] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#506a46] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Approve submission
          </button>
        </div>

        <div className="border-t border-[#edf0e8] pt-4">
          <label
            htmlFor={`reason-${id}`}
            className="mb-2 block text-xs font-medium text-[#52634d]"
          >
            Rejection reason{" "}
            <span className="font-normal text-[#71816c]">
              (optional)
            </span>
          </label>

          <textarea
            id={`reason-${id}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            rows={3}
            disabled={busy}
            placeholder="Add a note for this decision…"
            className="w-full resize-y rounded-xl border border-[#dde5d5] bg-white px-3 py-2.5 text-sm text-[#304432] placeholder:text-[#9ba79a] focus:border-[#8d2c2c] focus:outline-none focus:ring-2 focus:ring-[#8d2c2c]/10"
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError("");
              setConfirmDecision("rejected");
            }}
            className="mt-2 w-full rounded-xl border border-[#d9a19a] bg-white px-4 py-2.5 text-sm font-medium text-[#8d2c2c] transition hover:bg-[#fcf4f1] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reject submission
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg bg-[#fcf4f1] px-3 py-2 text-sm text-[#8d2c2c]"
          >
            {error}
          </p>
        )}
      </div>

      {confirmDecision && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#152319]/60 px-4 py-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`review-title-${id}`}
            aria-describedby={`review-description-${id}`}
            className="w-full max-w-md rounded-3xl border border-[#dde5d5] bg-[#f8f8f2] p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-5 flex items-center gap-3">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-2xl text-2xl ${
                  confirmDecision === "approved"
                    ? "bg-[#e4eddf] text-[#526e48]"
                    : "bg-[#f9e7e3] text-[#9a4a3d]"
                }`}
              >
                {confirmDecision === "approved" ? "✓" : "×"}
              </div>

              <h2
                id={`review-title-${id}`}
                className="font-serif text-2xl text-[#304432]"
              >
                {confirmDecision === "approved"
                  ? "Approve certificate?"
                  : "Reject certificate?"}
              </h2>
            </div>

            <div
              id={`review-description-${id}`}
              className="space-y-3 text-sm leading-relaxed text-[#52634d]"
            >
              {confirmDecision === "approved" ? (
                <>
                  <p>
                    You're about to approve this submission and
                    mark the learner's language proficiency as
                    verified at:
                  </p>

                  <div className="rounded-xl border border-[#dde5d5] bg-white px-4 py-3">
                    <span className="text-xs text-[#71816c]">
                      Selected CEFR level
                    </span>
                    <p className="mt-1 font-serif text-2xl text-[#304432]">
                      {cefr}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <p>
                    You're about to reject this certificate
                    submission.
                  </p>

                  {reason.trim() && (
                    <div className="rounded-xl border border-[#e9d3ce] bg-white px-4 py-3">
                      <span className="text-xs text-[#71816c]">
                        Rejection reason
                      </span>
                      <p className="mt-2 whitespace-pre-wrap break-words text-[#304432]">
                        {reason.trim()}
                      </p>
                    </div>
                  )}
                </>
              )}

              <p className="text-xs text-[#71816c]">
                This decision cannot currently be undone through
                the admin interface.
              </p>
            </div>

            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                ref={cancelButtonRef}
                type="button"
                disabled={busy}
                onClick={() => setConfirmDecision(null)}
                className="rounded-xl border border-[#dde5d5] bg-white px-5 py-3 text-sm font-medium text-[#52634d] transition hover:bg-[#edf0e8] disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void review(confirmDecision)}
                className={`rounded-xl px-5 py-3 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  confirmDecision === "approved"
                    ? "bg-[#627d55] hover:bg-[#506a46]"
                    : "bg-[#a34e43] hover:bg-[#893e34]"
                }`}
              >
                {busy
                  ? "Processing…"
                  : confirmDecision === "approved"
                    ? "Yes, approve"
                    : "Yes, reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
