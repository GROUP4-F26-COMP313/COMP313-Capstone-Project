"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ProfileForm from "@/components/ProfileForm";
import UsernameForm from "@/components/UsernameForm";
import ReputationScore from "@/components/ReputationScore";
import { clearGoogleClientCredential, forgetAccountEmail, forgetGoogleSignIn, knownAccountEmail } from "@/lib/googleSession";
import type { EditableProfile } from "@/lib/languages";

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<EditableProfile | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let ignore = false;
    fetch("/api/profile", { credentials: "include" })
      .then(async (response) => {
        if (response.status === 401) {
          router.replace("/");
          return null;
        }
        if (!response.ok) {
          throw new Error("Profile could not be loaded.");
        }
        return (await response.json()) as EditableProfile;
      })
      .then((body) => {
        if (!ignore && body) {
          setProfile(body);
        }
      })
      .catch(() => {
        if (!ignore) {
          setLoadError("Profile could not be loaded.");
        }
      });
    return () => {
      ignore = true;
    };
  }, [router]);

  async function logout() {
    const email = knownAccountEmail();
    await Promise.allSettled([
      fetch("/api/session/logout", {
        method: "POST",
        credentials: "include",
      }),
      clearGoogleClientCredential(email),
    ]);
    forgetAccountEmail();
    forgetGoogleSignIn();
    // Drop cached private pages before a different account signs in.
    window.location.replace("/");
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <div className="mb-6 flex items-center justify-between gap-4">
        <Link href="/dashboard" className="font-serif text-3xl tracking-tight no-underline">
          HolaThere
        </Link>
        <Link href="/dashboard" className="ml-auto rounded-full border border-[#e3d7c6] px-4 py-2">
          Dashboard
        </Link>
        <button
          className="rounded-full border border-[#e3d7c6] bg-transparent px-4 py-2"
          type="button"
          onClick={logout}
        >
          Log out
        </button>
      </div>
      {loadError ? (
        <p className="rounded-xl bg-[#fdecec] px-3 py-3 text-[#8d2c2c]" role="alert">
          {loadError}
        </p>
      ) : null}
      {profile && !profile.username ? <UsernameForm onSaved={setProfile} /> : null}
      {profile?.username ? <div className="mb-6"><ReputationScore value={profile.reputation} /></div> : null}
      {profile?.username ? <ProfileForm initialProfile={profile} /> : null}
      {!profile && !loadError ? <p className="text-[#6e655c]">Loading your profile…</p> : null}
    </main>
  );
}
