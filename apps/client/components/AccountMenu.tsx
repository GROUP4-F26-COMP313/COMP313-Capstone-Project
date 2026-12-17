"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import DashboardIcon from "@/components/DashboardIcon";

export default function AccountMenu({ name, initials, loggingOut, onLogout }: {
  name: string;
  initials: string;
  loggingOut: boolean;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function showMenu(last = false) {
    setOpen(true);
    window.requestAnimationFrame(() => {
      const items = wrapperRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
      items?.[last ? items.length - 1 : 0]?.focus();
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!open) return showMenu(event.key === "ArrowUp" || event.key === "End");
      const items = Array.from(wrapperRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }

  return (
    <div ref={wrapperRef} className="account-menu" onKeyDown={onKeyDown} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} type="button" className="profile-button" aria-label="Account menu" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? "account-options" : undefined} onClick={() => open ? setOpen(false) : showMenu()}>
        <span className="avatar profile-avatar" aria-hidden="true">{initials}</span>
        <span className="account-name"><span>{name}</span><small>Your account</small></span>
        <span className="mobile-edit-label">Account</span>
        <DashboardIcon name="chevron" size={16} />
      </button>
      {open && (
        <div className="account-options" id="account-options" role="menu" aria-label="Your account">
          <div className="account-menu-heading" role="presentation"><span>YOUR SPACE</span><strong>{name}</strong></div>
          <Link href="/profile" role="menuitem" aria-label="Edit profile" onClick={() => setOpen(false)}><DashboardIcon name="language" size={17} /><span>Edit profile<small>Make your profile yours</small></span><DashboardIcon name="arrow" size={14} /></Link>
          <Link href="/profile/misconducts" role="menuitem" aria-label="Conduct history" onClick={() => setOpen(false)}><DashboardIcon name="shield" size={17} /><span>Conduct history<small>View reports about your account</small></span><DashboardIcon name="arrow" size={14} /></Link>
          <div className="account-menu-divider" role="separator" />
          <button type="button" role="menuitem" className="account-menu-logout" onClick={onLogout} disabled={loggingOut}><DashboardIcon name="arrow" size={17} /><span>{loggingOut ? "Signing out…" : "Log out"}</span></button>
        </div>
      )}
    </div>
  );
}
