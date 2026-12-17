"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import BlockButton from "@/components/BlockButton";
import VerifiedBadge from "@/components/VerifiedBadge";
import type { BlockTarget } from "@/lib/blocks";
import ReputationScore from "@/components/ReputationScore";
import FeedbackTags from "@/components/FeedbackTags";
import type { FeedbackTagSummary } from "@/lib/reputationDetails";
import { LANGUAGES } from "@/lib/languages";

export interface PartnerProficient {
  language: string;
  claimed_cefr: string;
  verified: boolean;
}

export interface PartnerProfile {
  reputation: number;
  feedback_tags: FeedbackTagSummary[];
  display_name: string;
  native_language: string | null;
  proficient: PartnerProficient[];
  targets: string[];
}

export interface PartnerCardProps {
  username: string;
  open: boolean;
  onClose: () => void;
  // When set, the card offers a Block button for this person.
  blockTarget?: BlockTarget;
  // In a live call, blocking also leaves it.
  blockEndsCall?: boolean;
  onBlocked?: () => void;
  // When set, the card offers to call this person again (FR-016).
  onCallAgain?: () => void;
}

function languageLabel(tag: string): string {
  const known = LANGUAGES.find((language) => language.tag === tag);
  return known ? known.label : tag;
}

export default function PartnerCard({ username, open, onClose, blockTarget, blockEndsCall, onBlocked, onCallAgain }: PartnerCardProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [profile, setProfile] = useState<PartnerProfile | null>(null);
  const [loadedUsername, setLoadedUsername] = useState<string | null>(null);
  const [error, setError] = useState<{ username: string; message: string } | null>(null);

  if (!open && (profile !== null || loadedUsername !== null || error !== null)) {
    setProfile(null);
    setLoadedUsername(null);
    setError(null);
  }

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || username.trim() === "") {
      return;
    }
    let ignore = false;
    fetch(`/api/partners/${encodeURIComponent(username)}/profile`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Partner profile is unavailable.");
        }
        return (await response.json()) as PartnerProfile;
      })
      .then((body) => {
        if (!ignore) {
          setProfile(body);
          setLoadedUsername(username);
          setError(null);
        }
      })
      .catch(() => {
        if (!ignore) {
          setError({ username, message: "Partner profile is unavailable." });
        }
      });
    return () => {
      ignore = true;
    };
  }, [open, username]);

  const visible = loadedUsername === username ? profile : null;
  const visibleError = error?.username === username ? error.message : "";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="max-h-[calc(100dvh_-_2rem)] w-[min(28rem,calc(100%_-_2rem))] overflow-y-auto rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-6 text-[#1c1915] shadow-[0_18px_50px_rgba(58,36,16,0.08)] backdrop:bg-[#1c1915]/40"
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <h1 id={titleId} className="font-serif text-3xl font-medium tracking-tight">
        {visible?.display_name || "Partner profile"}
      </h1>
      {visibleError ? (
        <p className="mt-4 rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
          {visibleError}
        </p>
      ) : null}
      {!visible && !visibleError ? <p className="mt-4 text-[#6e655c]">Loading partner profile…</p> : null}
      {visible ? (
        <div className="mt-4 grid gap-4">
          <div><ReputationScore value={visible.reputation} /></div>
          <FeedbackTags tags={visible.feedback_tags ?? []} />
          <div>
            <h2 className="text-sm font-semibold">Native language</h2>
            <p>{visible.native_language ? languageLabel(visible.native_language) : ""}</p>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Proficient languages</h2>
            <ul className="mt-1 grid gap-1">
              {visible.proficient.map((row) => (
                <li key={row.language} className="flex items-center gap-2">
                  <span>{languageLabel(row.language)}</span>
                  <VerifiedBadge verified={row.verified} language={languageLabel(row.language)} />
                  <span>{row.claimed_cefr}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Languages I&apos;d like to practice:</h2>
            <ul className="mt-1 grid gap-1">
              {visible.targets.map((tag) => (
                <li key={tag}>{languageLabel(tag)}</li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {onCallAgain ? (
          <button
            type="button"
            className="rounded-full px-4 py-2 font-semibold"
            // Dashboard button styles outrank Tailwind's colours, so set them here.
            style={{ background: "#486e42", color: "#fff" }}
            onClick={() => {
              onCallAgain();
              dialogRef.current?.close();
            }}
          >
            Call again
          </button>
        ) : null}
        {blockTarget ? (
          <BlockButton
            target={blockTarget}
            name={visible?.display_name || username}
            endsCall={blockEndsCall}
            onBlocked={onBlocked}
          />
        ) : null}
        <button
          className="rounded-full border border-[#e3d7c6] bg-transparent px-4 py-2"
          type="button"
          onClick={() => dialogRef.current?.close()}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
