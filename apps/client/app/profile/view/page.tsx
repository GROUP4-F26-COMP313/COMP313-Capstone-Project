"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LANGUAGES, type EditableProfile } from "@/lib/languages";

const languageName = (tag: string | null) => LANGUAGES.find(language => language.tag === tag)?.label ?? "N/A";

export default function ProfileViewPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<EditableProfile | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/profile", { credentials: "include", cache: "no-store", signal: controller.signal });
        if (response.status === 401) return router.replace("/");
        if (!response.ok) throw new Error("Profile unavailable");
        const body = await response.json() as EditableProfile;
        if (!body.username && !controller.signal.aborted) return router.replace("/profile");
        if (!controller.signal.aborted) setProfile(body);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [router]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <Link href="/dashboard" className="font-serif text-3xl tracking-tight no-underline">HolaThere</Link>
        <Link href="/dashboard" className="rounded-full border border-[#dce3d4] px-4 py-2 text-sm text-[#536b50]">Back to dashboard</Link>
      </header>
      <section className="overflow-hidden rounded-3xl border border-[#dce3d4] bg-[#fffefa] shadow-[0_18px_50px_rgba(43,65,35,0.05)]">
        <div className="border-b border-[#e2e8da] bg-[#eef3e6] px-6 py-8 sm:px-9">
          <p className="mb-3 text-xs font-semibold tracking-[0.18em] text-[#7e9270]">YOUR PROFILE</p>
          <h1 className="font-serif text-4xl tracking-tight text-[#294a3e]">{profile?.display_name || "Your profile"}</h1>
          {profile?.username && <p className="mt-2 text-sm text-[#7e8e75]">@{profile.username}</p>}
        </div>
        <div className="grid gap-7 px-6 py-8 sm:px-9">
          {error && <p role="alert">Your profile couldn’t be loaded. Please refresh to try again.</p>}
          {!profile && !error && <p role="status">Loading your profile…</p>}
          {profile && <>
            <div><h2 className="mb-2 font-semibold text-[#365441]">A little about me</h2><p className="whitespace-pre-wrap text-sm leading-7 text-[#7d8875]">{profile.introduction || "No introduction added yet."}</p></div>
            <div className="grid gap-6 sm:grid-cols-2">
              <div><h2 className="mb-3 font-semibold text-[#365441]">Native language</h2><p className="text-sm text-[#7d8875]">{languageName(profile.native_language)}</p></div>
              <div><h2 className="mb-3 font-semibold text-[#365441]">Practicing</h2><p className="text-sm text-[#7d8875]">{profile.targets.length ? profile.targets.map(languageName).join(" · ") : "No target languages added yet."}</p></div>
            </div>
            <div><h2 className="mb-3 font-semibold text-[#365441]">Languages I speak</h2><div className="flex flex-wrap gap-2">{profile.proficient.length ? profile.proficient.map(language => <span className="rounded-lg bg-[#f0f3e9] px-3 py-2 text-sm text-[#6c7e5d]" key={language.language}>{languageName(language.language)} · {language.claimed_cefr}{language.verified ? " · Verified" : ""}</span>) : <p className="text-sm text-[#7d8875]">No additional languages added yet.</p>}</div></div>
            <div className="border-t border-[#e7ebdf] pt-5"><Link href="/profile" className="inline-flex rounded-full bg-[#1b6453] px-5 py-2.5 text-sm font-medium text-white">Edit profile</Link></div>
          </>}
        </div>
      </section>
    </main>
  );
}
