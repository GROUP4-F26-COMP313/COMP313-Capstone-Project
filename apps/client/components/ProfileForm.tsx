"use client";

import { FormEvent, useMemo, useState } from "react";
import CertificateUpload from "@/components/CertificateUpload";
import VerifiedBadge from "@/components/VerifiedBadge";
import {
  CEFR_LEVELS,
  LANGUAGES,
  type CefrLevel,
  type EditableProfile,
  type LanguageTag,
  type ProficientClaim,
} from "@/lib/languages";

interface ProfileFormProps {
  initialProfile: EditableProfile;
}

export default function ProfileForm({ initialProfile }: ProfileFormProps) {
  const [nativeLanguage, setNativeLanguage] = useState(initialProfile.native_language ?? "");
  const [introduction, setIntroduction] = useState(initialProfile.introduction ?? "");
  const [proficient, setProficient] = useState(
    initialProfile.proficient.map((row) => ({
      language: row.language,
      claimed_cefr: row.claimed_cefr,
    })),
  );
  const [targets, setTargets] = useState<LanguageTag[]>(initialProfile.targets);
  const [savedByLanguage, setSavedByLanguage] = useState(() => savedIndex(initialProfile.proficient));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  const usedProficient = useMemo(
    () => new Set(proficient.map((row) => row.language)),
    [proficient],
  );

  function updateRow(index: number, patch: Partial<(typeof proficient)[number]>) {
    setProficient((rows) =>
      rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    const next = LANGUAGES.find((language) => !usedProficient.has(language.tag));
    if (!next) {
      return;
    }
    setProficient((rows) => [...rows, { language: next.tag, claimed_cefr: "B1" }]);
  }

  function toggleTarget(tag: LanguageTag) {
    setTargets((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaved(false);
    if (!nativeLanguage) {
      setError("Native language is required.");
      return;
    }
    if (proficient.length === 0) {
      setError("Choose at least one proficient language.");
      return;
    }
    if (introduction.length > 500) {
      setError("Introduction must be at most 500 characters.");
      return;
    }
    setPending(true);
    const response = await fetch("/api/profile", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        native_language: nativeLanguage,
        introduction,
        proficient: proficient.map((row) => ({
          language: row.language,
          claimed_cefr: row.claimed_cefr,
        })),
        targets,
      }),
    });
    setPending(false);
    if (response.status === 401) {
      window.location.assign("/");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (EditableProfile & { message?: string })
      | null;
    if (!response.ok || !body?.proficient) {
      setError(body?.message || "Profile could not be saved.");
      return;
    }
    setProficient(
      body.proficient.map((row) => ({
        language: row.language,
        claimed_cefr: row.claimed_cefr,
      })),
    );
    setSavedByLanguage(savedIndex(body.proficient));
    setSaved(true);
  }

  return (
    <form
      className="grid gap-5 rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-6 shadow-[0_18px_50px_rgba(58,36,16,0.08)]"
      onSubmit={onSubmit}
    >
      <div>
        <h1 className="mb-2 font-serif text-4xl font-medium tracking-tight">Your profile</h1>
        <p className="text-[#6e655c]">{initialProfile.display_name}</p>
      </div>

      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="native-language">
          Native language
        </label>
        <select
          id="native-language"
          className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
          value={nativeLanguage}
          onChange={(event) => setNativeLanguage(event.target.value)}
        >
          <option value="">Choose a language</option>
          {LANGUAGES.map((language) => (
            <option key={language.tag} value={language.tag}>
              {language.label}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-semibold">Languages you can use</legend>
        {proficient.map((row, index) => {
          const saved = savedByLanguage[row.language];
          const label = languageLabel(row.language);
          return (
            <div className="grid gap-3 rounded-xl border border-[#e3d7c6] p-3" key={`${row.language}-${index}`}>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Proficient language ${index + 1}`}
                  className="min-w-40 flex-1 rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
                  value={row.language}
                  onChange={(event) => updateRow(index, { language: event.target.value as LanguageTag })}
                >
                  {LANGUAGES.map((language) => (
                    <option key={language.tag} value={language.tag}>
                      {language.label}
                    </option>
                  ))}
                </select>
                <VerifiedBadge verified={saved?.verified === true} language={label} />
                <select
                  aria-label={`CEFR level ${index + 1}`}
                  className="w-28 rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
                  value={row.claimed_cefr}
                  onChange={(event) =>
                    updateRow(index, { claimed_cefr: event.target.value as CefrLevel })
                  }
                >
                  {CEFR_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
                <button
                  className="rounded-full border border-[#e3d7c6] bg-transparent px-3 py-2"
                  type="button"
                  onClick={() =>
                    setProficient((rows) => rows.filter((_, rowIndex) => rowIndex !== index))
                  }
                >
                  Remove
                </button>
              </div>
              {saved?.id ? (
                <CertificateUpload
                  key={`${saved.id}:${row.language}`}
                  proficientLanguageId={saved.id}
                  language={row.language}
                  languageLabel={label}
                />
              ) : null}
            </div>
          );
        })}
        <div>
          <button
            className="rounded-full border border-[#e3d7c6] bg-transparent px-4 py-2 disabled:opacity-50"
            type="button"
            onClick={addRow}
            disabled={usedProficient.size >= LANGUAGES.length}
          >
            Add a language
          </button>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Languages you want to practice</legend>
        <div className="grid gap-2">
          {LANGUAGES.map((language) => (
            <label key={language.tag} className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={targets.includes(language.tag)}
                onChange={() => toggleTarget(language.tag)}
              />
              {language.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="introduction">
          Introduction
        </label>
        <textarea
          id="introduction"
          className="min-h-28 w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
          maxLength={500}
          value={introduction}
          onChange={(event) => setIntroduction(event.target.value)}
        />
        <p className="mt-1 text-sm text-[#6e655c]">{introduction.length} / 500</p>
      </div>

      {error ? (
        <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? <p className="rounded-xl bg-[#e8f6ee] px-3 py-3 text-[#1d6a42]">Profile saved.</p> : null}

      <div>
        <button
          className="rounded-full bg-[#c4512c] px-4 py-2 text-[#fff8f4] disabled:opacity-50"
          type="submit"
          disabled={pending}
        >
          {pending ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}

function languageLabel(tag: string): string {
  return LANGUAGES.find((language) => language.tag === tag)?.label ?? tag;
}

function savedIndex(rows: ProficientClaim[]): Record<string, { id: string; verified: boolean }> {
  const index: Record<string, { id: string; verified: boolean }> = {};
  for (const row of rows) {
    if (row.id) {
      index[row.language] = { id: row.id, verified: row.verified === true };
    }
  }
  return index;
}
