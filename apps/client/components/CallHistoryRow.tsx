import DashboardIcon from "@/components/DashboardIcon";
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
  return (
    <li className="history-row" aria-label={`Call with ${partnerNames(entry)}, ${formatWhen(entry.started_at)}`}>
      <span className={`language-symbol conversation-avatar ${color}`} aria-hidden="true">{partnerInitials(entry)}</span>
      <span className="conversation-copy">
        <strong>{partnerNames(entry)}</strong>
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
      </span>
    </li>
  );
}
