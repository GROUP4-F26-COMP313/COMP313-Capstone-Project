"use client";

import { useEffect, useRef, useState } from "react";
import type { LanguageTag } from "@/lib/languages";

// One exam from GET /exams, built on the server from the CEFR module's test
// templates, so this form never keeps its own list of exams.
interface ExamScore {
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  not_assessed: boolean;
}

interface Exam {
  id: string;
  label: string;
  scores: ExamScore[];
}

interface CertificateUploadProps {
  proficientLanguageId: string;
  language: LanguageTag;
  languageLabel: string;
}

interface SkillResult {
  outcome: string;
  cefr?: string;
}

type ModuleResult =
  | { outcome: "proposed"; cefr: string; source?: string }
  | { outcome: "borderline"; choices: string[]; source?: string }
  | { outcome: "unmapped"; source?: string }
  | {
      listening: SkillResult;
      reading: SkillResult;
      writing: SkillResult;
      speaking: SkillResult;
    };

interface PendingSubmission {
  status: string;
  module_result: ModuleResult;
}

export default function CertificateUpload({
  proficientLanguageId,
  language,
  languageLabel,
}: CertificateUploadProps) {
  // null while loading, then the exams offered for this language.
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [examId, setExamId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PendingSubmission | null>(null);
  const [pending, setPending] = useState(false);

  // The profile form remounts this component when the language changes, so
  // only loading the exams happens here.
  useEffect(() => {
    let ignore = false;
    fetch(`/api/exams?language=${encodeURIComponent(language)}`, { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Exams could not be loaded.");
        }
        return ((await response.json()) as { exams: Exam[] }).exams;
      })
      .then((list) => {
        if (!ignore) {
          setExams(list);
          setExamId(list[0]?.id ?? "");
        }
      })
      .catch(() => {
        if (!ignore) {
          setExams([]);
          setError("Exams could not be loaded. Refresh the page to try again.");
        }
      });
    return () => {
      ignore = true;
    };
  }, [language]);

  const selectedExam = exams?.find((item) => item.id === examId) ?? null;

  async function submitCertificate() {
    if (pending || result !== null) {
      return;
    }

    setError("");
    if (!selectedExam) {
      return;
    }
    const scores = scoresForExam(selectedExam);
    if (!scores) {
      setError("Enter the scores for this exam.");
      return;
    }
    if (!file || file.size === 0) {
      setError("Choose a certificate file.");
      return;
    }
    const body = new FormData();
    body.set("exam", selectedExam.id);
    body.set("scores", JSON.stringify(scores));
    body.set("file", file);
    setPending(true);
    const response = await fetch(
      `/api/proficient-languages/${proficientLanguageId}/certificates`,
      {
        method: "POST",
        credentials: "include",
        body,
      },
    );
    setPending(false);
    if (response.status === 401) {
      window.location.assign("/");
      return;
    }
    const payload = (await response.json().catch(() => null)) as
      | (PendingSubmission & { message?: string })
      | null;
    if (!response.ok || payload?.status !== "pending" || !payload.module_result) {
      setError(payload?.message || "Certificate could not be submitted.");
      return;
    }
    setResult({ status: payload.status, module_result: payload.module_result });
  }

  // The server checks each score against the exam's scale; this only turns
  // the typed text into numbers, or "NA" where the exam allows it.
  function scoresForExam(exam: Exam): Record<string, number | string> | null {
    const scores: Record<string, number | string> = {};
    for (const score of exam.scores) {
      const raw = values[score.name] ?? "";
      const value =
        score.not_assessed && raw.trim().toUpperCase() === "NA" ? "NA" : numeric(raw);
      if (value === null) {
        return null;
      }
      scores[score.name] = value;
    }
    return scores;
  }

  return (
    <div
      className="grid gap-3 border-t border-[#e3d7c6] pt-3"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
        }
      }}
    >
      <h2 className="text-sm font-semibold">Certificate for {languageLabel}</h2>
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor={`exam-${proficientLanguageId}`}>
          Exam
        </label>
        <select
          id={`exam-${proficientLanguageId}`}
          className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
          value={examId}
          onChange={(event) => {
            setExamId(event.target.value);
            setValues({});
          }}
          disabled={!exams?.length}
        >
          {exams === null ? <option value="">Loading exams…</option> : null}
          {exams?.length === 0 ? <option value="">No exams yet</option> : null}
          {exams?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      {exams?.length === 0 && !error ? (
        <p className="text-sm text-[#6e655c]">
          No certificate exams are available for {languageLabel} yet.
        </p>
      ) : null}
      {selectedExam ? (
        <div className={selectedExam.scores.length > 1 ? "grid gap-2 sm:grid-cols-2" : ""}>
          {selectedExam.scores.map((score) => (
            <ScoreField
              key={score.name}
              id={`${score.name}-${proficientLanguageId}`}
              label={score.label}
              placeholder={scorePlaceholder(score)}
              value={values[score.name] ?? ""}
              onChange={(value) => setValues((current) => ({ ...current, [score.name]: value }))}
            />
          ))}
        </div>
      ) : null}


      <div>
          
<div>
  <label className="mb-2 block text-sm font-semibold">
    Certificate file
  </label>

  <input
    ref={fileInputRef}
    id={`file-${proficientLanguageId}`}
    type="file"
    accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
    className="sr-only"
    onChange={(event) => {
      setFile(event.target.files?.[0] ?? null);
      setError("");
    }}
  />

  <div
    onDragOver={(event) => {
      event.preventDefault();
      setIsDragging(true);
    }}
    onDragLeave={(event) => {
      event.preventDefault();
      if (!event.currentTarget.contains(event.relatedTarget as Node)) {
        setIsDragging(false);
      }
    }}
    onDrop={(event) => {
      event.preventDefault();
      setIsDragging(false);

      const droppedFile = event.dataTransfer.files?.[0];

      if (droppedFile) {
        setFile(droppedFile);
        setError("");
      }
    }}
    className={`rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
      isDragging
        ? "border-[#627d55] bg-[#e8f0e3]"
        : "border-[#d8dfcf] bg-[#fbfbf7]"
    }`}
  >
    <div className="mb-3 text-3xl">📄</div>

        {file ? (
          <>
            <p className="break-all text-sm font-semibold text-[#304432]">
              {file.name}
            </p>
            <p className="mt-1 text-xs text-[#71816c]">
              {(file.size / 1024 / 1024).toFixed(2)} MB
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-[#304432]">
              Drag and drop your certificate here
            </p>
            <p className="mt-1 text-xs text-[#71816c]">
              or browse files from your device
            </p>
          </>
        )}

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="mt-4 rounded-full border border-[#cbd8c3] bg-white px-5 py-2 text-sm font-medium text-[#526e48] transition hover:bg-[#e8f0e3]"
        >
          {file ? "Choose a different file" : "Browse files"}
        </button>

        <p className="mt-3 text-xs text-[#8b9985]">
          PDF, JPG, or PNG
        </p>
      </div>
    </div>




        <input
          id={`file-${proficientLanguageId}`}
          className="block w-full text-sm"
          type="file"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </div>
      {error ? (
        <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <p className="rounded-xl bg-[#e8f6ee] px-3 py-3 text-[#1d6a42]" role="status">
          Certificate submitted. Status: {result.status}. {summarizeModule(result.module_result)}
        </p>
      ) : null}
      <div>
        <button
          className="rounded-full border border-[#e3d7c6] bg-transparent px-4 py-2 disabled:opacity-50"
          type="button"
          onClick={() => void submitCertificate()}
          disabled={pending || result !== null || !selectedExam}
        >
          {pending
            ? "Submitting…" : result
            ? "Certificate submitted": "Submit certificate"}
        </button>
      </div>
    </div>
  );
}

function ScoreField({
  id,
  label,
  placeholder,
  value,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className="mb-2 block text-sm font-semibold" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
        inputMode="decimal"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function numeric(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

// "0–9, half bands", "0–120", "0–12 or NA", built from the exam's scale.
function scorePlaceholder(score: ExamScore): string {
  const range = `${score.min}–${score.max}`;
  const steps = score.step === 1 ? "" : score.step === 0.5 ? ", half bands" : `, steps of ${score.step}`;
  return `${range}${steps}${score.not_assessed ? " or NA" : ""}`;
}

function summarizeModule(result: ModuleResult): string {
  if ("listening" in result) {
    return (["listening", "reading", "writing", "speaking"] as const)
      .map((skill) => {
        const item = result[skill];
        const label = skill.charAt(0).toUpperCase() + skill.slice(1);
        return item.outcome === "proposed" && item.cefr
          ? `${label}: proposed ${item.cefr}`
          : `${label}: ${item.outcome}`;
      })
      .join(". ");
  }
  if (result.outcome === "proposed") {
    return `Proposed level: ${result.cefr}.`;
  }
  if (result.outcome === "borderline") {
    return `Borderline: ${result.choices.join(" or ")}.`;
  }
  return "Unmapped.";
}
