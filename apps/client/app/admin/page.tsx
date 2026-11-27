
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const adminSections: Array<{
  title: string;
  description: string;
  href?: string;
  action?: string;
}> = [
  {
    title: "Certificate Management",
    description:
      "Review submitted language certificates and manage verification requests.",
    href: "/admin/certificates",
    action: "Manage certificates →",
  },
  {
    title: "User Management",
    description:
      "Manage user accounts and permissions.",
  },
  {
    title: "Misconduct reports",
    description:
      "Open a video report, the reporter's history, and the transcript.",
    href: "/admin/reports",
    action: "Review reports →",
  },
  {
    title: "Settings",
    description:
      "Manage administrative preferences.",
  },
];

export default function AdminPage() {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setLogoutError("");

    try {
      const response = await fetch("/api/session/logout", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Logout failed");
      }

      router.replace("/");
      router.refresh();
    } catch {
      setLogoutError("Could not log out. Please try again.");
      setLoggingOut(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f8f8f2] px-6 py-8 text-[#304432]">
      <div className="mx-auto max-w-6xl">

        <header className="mb-12 flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/admin"
            className="font-serif text-3xl"
          >
            holathere.
          </Link>

          <div className="flex items-center gap-3">
            <span className="rounded-full bg-[#e5ecd9] px-4 py-2 text-sm">
              Administration
            </span>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-xl border border-[#d8dfd0] px-4 py-2 text-sm font-medium text-[#55734d] transition-colors hover:bg-[#edf2e7] disabled:opacity-50"
            >
              {loggingOut ? "Logging out..." : "Log out"}
            </button>
          </div>
        </header>

        {logoutError && (
          <p role="alert" className="mb-6 text-sm text-red-700">
            {logoutError}
          </p>
        )}

        <section className="mb-10">
          <p className="mb-3 text-xs uppercase tracking-[0.2em] text-[#849575]">
            Administration Workspace
          </p>

          <h1 className="mb-4 font-serif text-5xl">
            Welcome, Admin.
          </h1>

          <p className="max-w-xl text-[#71816c]">
            Manage your community, review certificate
            submissions, and keep HolaThere running smoothly.
          </p>
        </section>

        <section className="grid gap-5 md:grid-cols-2">
          {adminSections.map((section) => (
            <article
              key={section.title}
              className="rounded-3xl border border-[#dde5d5] bg-white p-7"
            >
              <span className="mb-5 inline-block rounded-full bg-[#edf2e7] px-3 py-1 text-xs text-[#647c57]">
                {section.href ? "Open" : "Coming soon"}
              </span>

              <h2 className="mb-3 font-serif text-2xl">
                {section.title}
              </h2>

              <p className="mb-7 text-sm leading-6 text-[#798775]">
                {section.description}
              </p>

              {section.href ? (
                <Link
                  href={section.href}
                  className="inline-block rounded-xl bg-[#55734d] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#405c39]"
                >
                  {section.action}
                </Link>
              ) : (
                <span className="text-sm font-medium text-[#849575]">
                  Not available yet
                </span>
              )}
            </article>
          ))}
        </section>

      </div>
    </main>
  );
}
