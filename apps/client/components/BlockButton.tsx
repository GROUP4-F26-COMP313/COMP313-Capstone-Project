"use client";

import { useState } from "react";
import { blockConfirmation } from "@/lib/blockConfirmation";
import { BlockApiError, blockUser, type BlockTarget } from "@/lib/blocks";

// A standalone Block control with an inline confirm step. Blocking also ends
// any friendship, so the confirm says so.
export default function BlockButton({
  target,
  name,
  onBlocked,
  endsCall = false,
}: {
  target: BlockTarget;
  name: string;
  onBlocked?: () => void;
  endsCall?: boolean;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "saving" | "done">("idle");
  const [error, setError] = useState("");

  async function confirm() {
    setStep("saving");
    setError("");
    try {
      await blockUser(target);
      setStep("done");
      onBlocked?.();
    } catch (caught) {
      setStep("confirm");
      setError(
        caught instanceof BlockApiError && caught.status === 401
          ? "Sign in again to block this person."
          : "This person could not be blocked.",
      );
    }
  }

  if (step === "done") {
    return (
      <p className="block-button-done text-sm text-[#486e42]" role="status">
        {blockConfirmation(name)}
      </p>
    );
  }

  if (step === "idle") {
    return (
      <button
        type="button"
        className="block-button rounded-full bg-[#c0392b] px-4 py-2 text-white hover:bg-[#a93226]"
        // Dashboard button styles outrank Tailwind's text colour, so set it here.
        style={{ color: "#fff" }}
        aria-label={`Block ${name}`}
        onClick={() => setStep("confirm")}
      >
        Block
      </button>
    );
  }

  return (
    <div className="block-button-confirm flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={`Block ${name}`}>
      <span className="text-[#1c1915]">
        Block {name}?{endsCall ? " This ends the call." : ""} You won&apos;t be matched again, and you&apos;ll stop being friends.
      </span>
      <button
        type="button"
        className="rounded-full bg-[#c0392b] px-3 py-1 text-white hover:bg-[#a93226] disabled:opacity-60"
        // Dashboard button styles outrank Tailwind's text colour, so set it here.
        style={{ color: "#fff" }}
        disabled={step === "saving"}
        onClick={() => void confirm()}
      >
        {step === "saving" ? "Blocking…" : endsCall ? "Block and Leave" : "Block"}
      </button>
      <button
        type="button"
        className="rounded-full border border-[#e3d7c6] bg-transparent px-3 py-1 disabled:opacity-60"
        disabled={step === "saving"}
        onClick={() => {
          setStep("idle");
          setError("");
        }}
      >
        Cancel
      </button>
      {error && (
        <span className="w-full text-[#8d2c2c]" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
