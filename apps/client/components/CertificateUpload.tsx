"use client";

import { useState } from "react";

const EXAMS = [
  { id: "ielts_overall", label: "IELTS overall" },
  { id: "celpip_general", label: "CELPIP General" },
  { id: "toefl_ibt_0_120", label: "TOEFL iBT 0–120" },
  { id: "toefl_ibt_1_6", label: "TOEFL iBT 1–6" },
] as const;

type ExamId = (typeof EXAMS)[number]["id"];

interface CertificateUploadProps {
  proficientLanguageId: string;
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
  languageLabel,
}: CertificateUploadProps) {
  const [exam, setExam] = useState<ExamId>("ielts_overall");
  const [overall, setOverall] = useState("");
  const [band, setBand] = useState("");
  const [total, setTotal] = useState("");
  const [listening, setListening] = useState("");
  const [reading, setReading] = useState("");
  const [writing, setWriting] = useState("");
  const [speaking, setSpeaking] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PendingSubmission | null>(null);
  const [pending, setPending] = useState(false);

  async function submitCertificate() {
    setError("");
    const scores = scoresForExam();
    if (!scores) {
      setError("Enter the scores for this exam.");
      return;
    }
    if (!file || file.size === 0) {
      setError("Choose a certificate file.");
      return;
    }
    const body = new FormData();
    body.set("exam", exam);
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

  function scoresForExam(): Record<string, number | string> | null {
    if (exam === "ielts_overall") {
      const value = numeric(overall);
      return value === null ? null : { overall: value };
    }
    if (exam === "toefl_ibt_1_6") {
      const value = numeric(band);
      return value === null ? null : { band: value };
    }
    if (exam === "toefl_ibt_0_120") {
      const value = numeric(total);
      return value === null ? null : { total: value };
    }
    const listeningScore = celpip(listening);
    const readingScore = celpip(reading);
    const writingScore = celpip(writing);
    const speakingScore = celpip(speaking);
    if (
      listeningScore === null ||
      readingScore === null ||
      writingScore === null ||
      speakingScore === null
    ) {
      return null;
    }
    return {
      listening: listeningScore,
      reading: readingScore,
      writing: writingScore,
      speaking: speakingScore,
    };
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
          value={exam}
          onChange={(event) => setExam(event.target.value as ExamId)}
        >
          {EXAMS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      {exam === "ielts_overall" ? (
        <ScoreField
          id={`overall-${proficientLanguageId}`}
          label="Overall band"
          placeholder="0–9, half bands"
          value={overall}
          onChange={setOverall}
        />
      ) : null}
      {exam === "toefl_ibt_1_6" ? (
        <ScoreField
          id={`band-${proficientLanguageId}`}
          label="Band"
          placeholder="1–6, half bands"
          value={band}
          onChange={setBand}
        />
      ) : null}
      {exam === "toefl_ibt_0_120" ? (
        <ScoreField
          id={`total-${proficientLanguageId}`}
          label="Total"
          placeholder="0–120"
          value={total}
          onChange={setTotal}
        />
      ) : null}
      {exam === "celpip_general" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <ScoreField
            id={`listening-${proficientLanguageId}`}
            label="Listening"
            placeholder="0–12 or NA"
            value={listening}
            onChange={setListening}
          />
          <ScoreField
            id={`reading-${proficientLanguageId}`}
            label="Reading"
            placeholder="0–12 or NA"
            value={reading}
            onChange={setReading}
          />
          <ScoreField
            id={`writing-${proficientLanguageId}`}
            label="Writing"
            placeholder="0–12 or NA"
            value={writing}
            onChange={setWriting}
          />
          <ScoreField
            id={`speaking-${proficientLanguageId}`}
            label="Speaking"
            placeholder="0–12 or NA"
            value={speaking}
            onChange={setSpeaking}
          />
        </div>
      ) : null}
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor={`file-${proficientLanguageId}`}>
          Certificate file
        </label>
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
          disabled={pending}
        >
          {pending ? "Submitting…" : "Submit certificate"}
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

function celpip(raw: string): number | "NA" | null {
  if (raw.trim().toUpperCase() === "NA") {
    return "NA";
  }
  return numeric(raw);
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
