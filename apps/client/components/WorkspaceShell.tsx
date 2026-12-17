"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import DashboardIcon from "@/components/DashboardIcon";
import AccountMenu from "@/components/AccountMenu";

import {
  clearGoogleClientCredential,
  forgetAccountEmail,
  forgetGoogleSignIn,
  knownAccountEmail,
} from "@/lib/googleSession";

import type { EditableProfile } from "@/lib/languages";

export default function WorkspaceShell({
  children,
  activePage = "Friends",
}: {
  children: ReactNode;
  activePage?: "Overview" | "Friends" | "Messages";
}) {
  const router = useRouter();

  const [profile, setProfile] = useState<EditableProfile | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);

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

        if (!response.ok) {
          throw new Error("Unable to load profile.");
        }

        const data = (await response.json()) as EditableProfile;

        if (controller.signal.aborted) return;

        if (data.role === "admin") {
          router.replace("/admin");
          return;
        }

        if (!data.username) {
          router.replace("/profile");
          return;
        }

        if (data.guidelines_accepted === false) {
          router.replace("/guidelines");
          return;
        }

        setProfile(data);
      } catch {
        if (!controller.signal.aborted) {
          setProfileError("Unable to load your account.");
        }
      }
    }

    void loadProfile();

    return () => controller.abort();
  }, [router]);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (helpOpen && !dialog?.open) {
      dialog?.showModal();
    }

    if (!helpOpen && dialog?.open) {
      dialog.close();
    }
  }, [helpOpen]);

  const displayName =
    profile?.display_name?.trim() ||
    profile?.username ||
    "Your account";

  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map(word => Array.from(word)[0])
    .join("")
    .toUpperCase();

  async function logout() {
    setLoggingOut(true);
    setLogoutError("");

    try {
      const response = await fetch("/api/session/logout", {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok && response.status !== 401) {
        throw new Error("Logout failed.");
      }

      await Promise.allSettled([
        clearGoogleClientCredential(knownAccountEmail()),
      ]);

      forgetAccountEmail();
      forgetGoogleSignIn();

      // Drop cached private pages before a different account signs in.
      window.location.replace("/");
    } catch {
      setLogoutError(
        "We couldn't sign you out. Please try again.",
      );

      setLoggingOut(false);
    }
  }

  return (
    <div className="holathere-dashboard app-shell">

      <aside className="sidebar">
        <Link
          className="brand"
          href="/dashboard"
          aria-label="HolaThere dashboard"
        >
          <span className="brand-mark">
            h<span>“</span>
          </span>

          <span>
            hola<span className="brand-there">there</span>
            <span className="brand-dot">.</span>
          </span>
        </Link>

        <div className="workspace-label">YOUR SPACE</div>

        <nav aria-label="Main navigation">
          <Link
            className={`nav-item ${activePage === "Overview" ? "active" : ""}`}
            href="/dashboard#overview"
            aria-current={activePage === "Overview" ? "page" : undefined}
          >
            <DashboardIcon name="grid" />
            Overview
            {activePage === "Overview" && (
              <span className="nav-active-dot" />
            )}
          </Link>

          <Link
            className="nav-item"
            href="/dashboard#history"
          >
            <DashboardIcon name="clock" />
            Conversations
          </Link>

          <Link
            className={`nav-item ${activePage === "Friends" ? "active" : ""}`}
            href="/friends"
            aria-current={activePage === "Friends" ? "page" : undefined}
          >
            <DashboardIcon name="users" />
            Friends
            {activePage === "Friends" && (
              <span className="nav-active-dot" />
            )}
          </Link>

          <Link
            className={`nav-item ${activePage === "Messages" ? "active" : ""}`}
            href="/messages"
            aria-current={activePage === "Messages" ? "page" : undefined}
          >
            <DashboardIcon name="message" />
            Messages
            {activePage === "Messages" && <span className="nav-active-dot" />}
          </Link>

          <Link
            className="nav-item"
            href="/dashboard#language-stats"
          >
            <DashboardIcon name="language" />
            Language stats
          </Link>
        </nav>

        <div className="sidebar-note">
          <div className="note-art" aria-hidden="true">
            <span>hola!</span>
            <span>hello.</span>
          </div>

          <h3>
            A little conversation.
            <br />
            A whole new connection.
          </h3>

          <p>Make room for another point of view.</p>
        </div>

        <div className="sidebar-bottom">
          <span className="sidebar-caption">
            A space for real conversations.
          </span>
        </div>
      </aside>

      <div className="page-shell">
        <header className="topbar">
          <span className="breadcrumb">
            Your space <span>/</span>
            <strong>{activePage}</strong>
          </span>

          <div className="topbar-right">
            <button
              className="icon-button help-button"
              aria-label={`${activePage} help`}
              onClick={() => setHelpOpen(true)}
            >
              <DashboardIcon name="help" />
            </button>

            <span className="topbar-divider" />

            {profile ? (
              <AccountMenu
                name={displayName}
                initials={initials}
                loggingOut={loggingOut}
                onLogout={logout}
              />
            ) : (
              <span className="sample-caption">
                {profileError ? "Account unavailable" : "Loading account..."}
              </span>
            )}
          </div>
        </header>

        <main>
          {logoutError && (
            <p className="dashboard-error" role="alert">
              {logoutError}
            </p>
          )}

          {profileError && (
            <p className="dashboard-error" role="alert">
              {profileError}
            </p>
          )}

          {profile && children}

          <footer className="page-footer">
            <span>
              Made for the conversations that bring us closer.
            </span>
            <span>HolaThere · Your space</span>
          </footer>
        </main>
      </div>

      <dialog
        ref={dialogRef}
        className="detail-dialog"
        onCancel={() => setHelpOpen(false)}
        onClick={event => {
          if (event.target === event.currentTarget) {
            setHelpOpen(false);
          }
        }}
      >
        <button
          className="dialog-close icon-button"
          aria-label="Close help"
          onClick={() => setHelpOpen(false)}
        >
          <DashboardIcon name="close" />
        </button>

        <span className="dialog-icon">
          <DashboardIcon name="users" size={27} />
        </span>

        <span className="eyebrow">YOUR CONNECTIONS</span>

        <h2>Stay connected beyond hello.</h2>

        <p>
          Send friend requests to people you've shared
          a connected conversation with.
        </p>

        <p className="dialog-muted">
          Manage incoming requests, accept new friends
          or remove existing connections from your friends page.
        </p>

        <button
          className="join-button dialog-action"
          onClick={() => setHelpOpen(false)}
        >
          Got it
          <DashboardIcon name="check" size={17} />
        </button>
      </dialog>
    </div>
  );
}
