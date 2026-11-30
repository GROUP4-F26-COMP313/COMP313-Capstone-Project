"use client";

import { useEffect, useRef, useState } from "react";
import { leaveGroup } from "@/lib/chat";
import { LEAVE_GROUPS_EVENT, type SharedGroup } from "@/lib/leaveGroupsOffer";

// After a block (18.10): a checklist of the group chats the blocker shares with
// that person. "Leave all groups" is on by default and ticks every group below.
// It is mounted once in the root layout so it still shows after a call screen
// closes. Leaving uses 22.9's leave action, one group at a time.
export default function LeaveGroupsPrompt() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [groups, setGroups] = useState<SharedGroup[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [done, setDone] = useState("");

  useEffect(() => {
    function offered(event: Event) {
      const incoming = (event as CustomEvent<SharedGroup[]>).detail ?? [];
      if (incoming.length === 0) return;
      // A second block while the prompt is open adds its groups to the list.
      setGroups((current) => {
        const known = new Set(current.map((group) => group.id));
        return [...current, ...incoming.filter((group) => !known.has(group.id))];
      });
      setSelected((current) => new Set([...current, ...incoming.map((group) => group.id)]));
      setFailed([]);
      setDone("");
    }
    window.addEventListener(LEAVE_GROUPS_EVENT, offered);
    return () => window.removeEventListener(LEAVE_GROUPS_EVENT, offered);
  }, []);

  // A modal dialog sits above any other open dialog, such as the report panel.
  const open = groups.length > 0;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  // "You left…" closes on its own.
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => close(), 2500);
    return () => window.clearTimeout(timer);
  }, [done]);

  function close() {
    if (leaving) return;
    setGroups([]);
    setSelected(new Set());
    setFailed([]);
    setDone("");
  }

  const allSelected = groups.length > 0 && groups.every((group) => selected.has(group.id));

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(groups.map((group) => group.id)) : new Set());
  }

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function leaveSelected() {
    const chosen = groups.filter((group) => selected.has(group.id));
    if (leaving || chosen.length === 0) return;
    setLeaving(true);
    setFailed([]);
    const results = await Promise.allSettled(chosen.map((group) => leaveGroup(group.id)));
    const failedIds = chosen
      .filter((_, index) => results[index].status === "rejected")
      .map((group) => group.id);
    setLeaving(false);
    if (failedIds.length > 0) {
      // Keep only what still needs doing, so Try again retries just those.
      setGroups((current) => current.filter((group) => failedIds.includes(group.id)));
      setSelected(new Set(failedIds));
      setFailed(failedIds);
      return;
    }
    const left = chosen.length;
    setDone(left === 1 ? `You left ${chosen[0].name}.` : `You left ${left} groups.`);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="leave-groups-title"
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-6 text-[#1c1915] shadow-[0_18px_50px_rgba(58,36,16,0.18)] backdrop:bg-black/30"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 id="leave-groups-title" className="font-serif text-xl font-medium">
        Leave shared groups?
      </h2>
      {done ? (
        <p className="mt-3 text-sm text-[#486e42]" role="status">
          {done}
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-[#6e655c]">
            You&apos;re in {groups.length === 1 ? "a group chat" : "group chats"} with this person.
            You won&apos;t see each other&apos;s messages there either way.
          </p>
          <label className="mt-4 flex items-center gap-3 border-b border-[#e3d7c6] pb-3 font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#486e42]"
              checked={allSelected}
              disabled={leaving}
              onChange={(event) => toggleAll(event.target.checked)}
            />
            Leave all groups
          </label>
          <ul className="mt-2 grid max-h-60 gap-1 overflow-y-auto" aria-label="Shared groups">
            {groups.map((group) => (
              <li key={group.id}>
                <label className="flex items-center gap-3 py-1 pl-4">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#486e42]"
                    checked={selected.has(group.id)}
                    disabled={leaving}
                    onChange={(event) => toggle(group.id, event.target.checked)}
                  />
                  {group.name}
                </label>
              </li>
            ))}
          </ul>
          {failed.length > 0 && (
            <p className="mt-3 text-sm text-[#8d2c2c]" role="alert">
              {failed.length === 1 ? "One group" : `${failed.length} groups`} couldn&apos;t be left. Try again, or leave from Messages.
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60"
              // Dashboard button styles outrank Tailwind's colours, so set them here.
              style={{ background: "#c0392b", color: "#fff" }}
              disabled={leaving || selected.size === 0}
              onClick={() => void leaveSelected()}
            >
              {leaving ? "Leaving…" : failed.length > 0 ? "Try again" : "Leave selected"}
            </button>
            <button
              type="button"
              className="rounded-full border border-[#e3d7c6] px-4 py-2 text-sm font-semibold disabled:opacity-60"
              style={{ background: "transparent", color: "#1c1915" }}
              disabled={leaving}
              onClick={close}
            >
              Stay
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
