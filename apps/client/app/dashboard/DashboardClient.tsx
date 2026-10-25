"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Dashboard from "@/components/Dashboard";
import type { EditableProfile } from "@/lib/languages";
import "./dashboard.css";

export default function DashboardClient() {
  const router = useRouter();
  const [profile, setProfile] = useState<EditableProfile | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadProfile() {
      try {
        const response = await fetch("/api/profile", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (!response.ok) throw new Error("Profile unavailable");
       
        const body = (await response.json()) as EditableProfile;
          if (controller.signal.aborted) return;

          // Send administrators to their own dashboard.
          if (body.role === "admin") {
            router.replace("/admin");
            return;
          }

          if (!body.username) {
            router.replace("/profile");
            return;
        }
        // if (body.guidelines_accepted === false) {
        //   router.replace("/guidelines");
        //   return;
        // } PLEASE DON'T FORGET MEEEEEEE
        setProfile(body);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    }

    void loadProfile();
    return () => controller.abort();
  }, [router]);

  if (profile) {
    return <Dashboard key={`${profile.username}:${profile.targets.join(",")}`} profile={profile} />;
  }

  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 px-6 py-20" aria-busy={!loadError}>
      <Link href="/" className="font-serif text-3xl">HolaThere</Link>
      <h1 className="font-serif text-3xl">Your space</h1>
      {loadError ? (
        <>
          <p role="alert">We couldn’t load your dashboard. Please try again.</p>
          <button className="w-fit rounded-full border border-[#e3d7c6] px-4 py-2" onClick={() => window.location.reload()}>
            Try again
          </button>
        </>
      ) : <p role="status">Loading your dashboard…</p>}
    </main>
  );
}