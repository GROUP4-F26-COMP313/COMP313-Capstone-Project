"use client";

import { useEffect, useRef, useState } from "react";

const ENGLISH_EXAMS = [
  { id: "ielts_overall", label: "IELTS overall" },
  { id: "celpip_general", label: "CELPIP General" },
  { id: "toefl_ibt_0_120", label: "TOEFL iBT 0–120" },
  { id: "toefl_ibt_1_6", label: "TOEFL iBT 1–6" },
] as const;

const FRENCH_EXAMS = [
  { id: "tef_canada", label: "TEF Canada" },
  { id: "tcf_canada", label: "TCF Canada" },
] as const;

type ExamId =
  | (typeof ENGLISH_EXAMS)[number]["id"]
  | (typeof FRENCH_EXAMS)[number]["id"];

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
  const isFrench = languageLabel.trim().toLowerCase() === "french";

  const availableExams = isFrench ? FRENCH_EXAMS : ENGLISH_EXAMS;

  const [exam, setExam] = useState<ExamId>(
    isFrench ? "tef_canada" : "ielts_overall"
  );

  useEffect(() => {
    setExam(isFrench ? "tef_canada" : "ielts_overall");
    setOverall("");
    setBand("");
    setTotal("");
    setListening("");
    setReading("");
    setWriting("");
    setSpeaking("");
    setFile(null);
    setResult(null);
    setError("");
  }, [isFrench]);

  const selectedExam = availableExams.some((item) => item.id === exam)
    ? exam
    : availableExams[0].id;
  const [overall, setOverall] = useState("");
  const [band, setBand] = useState("");
  const [total, setTotal] = useState("");
  const [listening, setListening] = useState("");
  const [reading, setReading] = useState("");
  const [writing, setWriting] = useState("");
  const [speaking, setSpeaking] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PendingSubmission | null>(null);
  const [pending, setPending] = useState(false);

  async function submitCertificate() {
    if (pending || result !== null) {
      return;
    }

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
    body.set("exam", selectedExam);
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
    if (selectedExam  === "ielts_overall") {
      const value = numeric(overall);
      return value === null ? null : { overall: value };
    }
    if (selectedExam  === "toefl_ibt_1_6") {
      const value = numeric(band);
      return value === null ? null : { band: value };
    }
    if (selectedExam  === "toefl_ibt_0_120") {
      const value = numeric(total);
      return value === null ? null : { total: value };
    }
    if (selectedExam !== "celpip_general") {
      return null;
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
          value={selectedExam}
          onChange={(event) => setExam(event.target.value as ExamId)}
        >
          {availableExams.map((item) => (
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

      {(selectedExam === "tef_canada" ||
        selectedExam === "tcf_canada") && (
        <div className="grid gap-2 sm:grid-cols-2">
          <ScoreField
            id={`french-listening-${proficientLanguageId}`}
            label="Listening score"
            placeholder={
              selectedExam === "tef_canada" ? "0–699" : "100–699"
            }
            value={listening}
            onChange={setListening}
          />

          <ScoreField
            id={`french-reading-${proficientLanguageId}`}
            label="Reading score"
            placeholder={
              selectedExam === "tef_canada" ? "0–699" : "100–699"
            }
            value={reading}
            onChange={setReading}
          />

          <ScoreField
            id={`french-writing-${proficientLanguageId}`}
            label="Writing score"
            placeholder={
              selectedExam === "tef_canada" ? "0–699" : "0–20"
            }
            value={writing}
            onChange={setWriting}
          />

          <ScoreField
            id={`french-speaking-${proficientLanguageId}`}
            label="Speaking score"
            placeholder={
              selectedExam === "tef_canada" ? "0–699" : "0–20"
            }
            value={speaking}
            onChange={setSpeaking}
          />
        </div>
      )}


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
          disabled={pending || result !== null || isFrench}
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
