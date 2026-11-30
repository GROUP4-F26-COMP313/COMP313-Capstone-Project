"use client";

import { useState } from "react";
import { useCallInvite } from "@/components/CallInvites";
import DashboardIcon from "@/components/DashboardIcon";
import PartnerCard from "@/components/PartnerCard";
import ActivityStatus from "@/components/ActivityStatus";
import {
  formatDuration,
  formatWhen,
  partnerInitials,
  partnerLanguages,
  partnerNames,
  type CallHistoryEntry,
} from "@/lib/callHistory";

const avatarColors: Record<string, string> = { en: "mint", es: "peach", fr: "lavender" };

// One past call. Uses the history-row styles in app/dashboard/dashboard.css,
// so it must render inside a .holathere-dashboard element.
export default function CallHistoryRow({ entry }: { entry: CallHistoryEntry }) {
  const color = avatarColors[entry.partners[0]?.native_language ?? ""] ?? "mint";
  // A partner's display name is their username, which the partner card looks up.
  const [profileFor, setProfileFor] = useState<string | null>(null);
  // Only a connected one-to-one call can be used to block (the server checks too).
  const blockTarget = entry.connected && entry.partners.length === 1
    ? { session_id: entry.id }
    : undefined;
  // Calling again is offered on the dashboard, for the same calls as Block.
  const invites = useCallInvite();
  const callAgain = invites && blockTarget
    ? () => invites.callAgain(entry.id, partnerNames(entry))
    : undefined;
  return (
    <li className="history-row" aria-label={`Call with ${partnerNames(entry)}, ${formatWhen(entry.started_at)}`}>
      <span className={`language-symbol conversation-avatar ${color}`} aria-hidden="true">{partnerInitials(entry)}</span>
      <span className="conversation-copy">
        <strong>{partnerNames(entry)}</strong>
        {entry.partners.length === 1 && (
          <ActivityStatus sessionId={entry.id} />
        )}
        <span className="conversation-topic">{partnerLanguages(entry)}</span>
        <span className="conversation-meta">
          <time dateTime={entry.started_at}>{formatWhen(entry.started_at)}</time>
          {entry.connected ? null : <span className="conversation-language pink">Didn’t connect</span>}
          {entry.connected && entry.path === "relay" ? <span>Relayed connection</span> : null}
        </span>
      </span>
      <span className="conversation-end">
        <span className="conversation-duration">
          <DashboardIcon name="clock" size={13} />
          <span>
            <span className="sr-only">Duration </span>
            {formatDuration(entry.duration_seconds)}
          </span>
        </span>
        {entry.partners.map(partner => partner.display_name ? (
          <button
            key={partner.display_name}
            type="button"
            className="conversation-open"
            aria-label={`View ${partner.display_name}’s profile`}
            title={`View ${partner.display_name}’s profile`}
            onClick={() => setProfileFor(partner.display_name)}
          >
            <DashboardIcon name="arrow" size={14} />
          </button>
        ) : null)}
      </span>
      <PartnerCard username={profileFor ?? ""} open={profileFor !== null} onClose={() => setProfileFor(null)} blockTarget={blockTarget} onCallAgain={callAgain} />
    </li>
  );
}
