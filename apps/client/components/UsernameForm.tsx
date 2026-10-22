"use client";

import { FormEvent, useState } from "react";
import type { EditableProfile } from "@/lib/languages";

interface UsernameFormProps {
  onSaved: (profile: EditableProfile) => void;
}

export default function UsernameForm({ onSaved }: UsernameFormProps) {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    const result = await fetch("/api/session/username", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (!result.ok) {
      setPending(false);
      const body = (await result.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message || "Username could not be saved.");
      return;
    }
    const profileResponse = await fetch("/api/profile", { credentials: "include" });
    setPending(false);
    if (!profileResponse.ok) {
      setError("Username was saved, but the profile could not be loaded.");
      return;
    }
    onSaved((await profileResponse.json()) as EditableProfile);
  }

  return (
    <form
      className="grid gap-5 rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-6 shadow-[0_18px_50px_rgba(58,36,16,0.08)]"
      onSubmit={onSubmit}
    >
      <div>
        <h1 className="mb-2 font-serif text-4xl font-medium tracking-tight">Choose a username</h1>
        <p className="leading-relaxed text-[#6e655c]">
          This Google account is new here. Your username becomes your display name. The rest of
          HolaThere stays closed until it is saved.
        </p>
      </div>
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="username">
          Username
        </label>
        <input
          id="username"
          className="w-full rounded-xl border border-[#e3d7c6] bg-white px-3 py-2"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
        />
        <p className="mt-1 text-sm text-[#6e655c]">
          1 to 32 characters. Start with a letter. Letters, digits, and underscores only.
        </p>
      </div>
      {error ? <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]">{error}</p> : null}
      <div>
        <button
          className="rounded-full bg-[#c4512c] px-4 py-2 text-[#fff8f4] disabled:opacity-50"
          type="submit"
          disabled={pending}
        >
          {pending ? "Saving…" : "Save username"}
        </button>
      </div>
    </form>
  );
}
