import { LANGUAGES } from "@/lib/languages";

// Response of GET /sessions (specs/contracts/interfaces.md).
export interface CallPartner {
  display_name: string;
  native_language: string | null;
  proficient: string[];
  targets: string[];
}

export interface CallHistoryEntry {
  id: string;
  kind: "queue" | "friend" | "group" | "rerequest";
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  connected: boolean;
  path: "direct" | "relay" | null;
  partners: CallPartner[];
}

export type CallHistoryResult =
  | { status: "ok"; sessions: CallHistoryEntry[] }
  | { status: "unauthenticated" }
  | { status: "error" };

export async function fetchCallHistory(signal?: AbortSignal): Promise<CallHistoryResult> {
  const response = await fetch("/api/sessions", {
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (response.status === 401) return { status: "unauthenticated" };
  if (!response.ok) return { status: "error" };
  const body = (await response.json()) as { sessions?: CallHistoryEntry[] };
  return { status: "ok", sessions: body.sessions ?? [] };
}

export function languageLabel(tag: string | null): string | null {
  return LANGUAGES.find(language => language.tag === tag)?.label ?? null;
}

export function partnerNames(entry: CallHistoryEntry): string {
  const names = entry.partners.map(partner => partner.display_name).filter(Boolean);
  return names.length ? names.join(", ") : "Former partner";
}

export function partnerInitials(entry: CallHistoryEntry): string {
  const name = entry.partners[0]?.display_name.trim() ?? "";
  return Array.from(name).slice(0, 2).join("").toUpperCase() || "?";
}

// "Speaks English · Learning French" for a one-to-one call.
export function partnerLanguages(entry: CallHistoryEntry): string {
  if (entry.partners.length !== 1) return `${entry.partners.length} people`;
  const partner = entry.partners[0];
  const parts: string[] = [];
  const native = languageLabel(partner.native_language);
  if (native) parts.push(`Speaks ${native}`);
  const learning = partner.targets.map(languageLabel).filter(Boolean);
  if (learning.length) parts.push(`Learning ${learning.join(", ")}`);
  return parts.join(" · ") || "Languages not shared";
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const whenFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatWhen(iso: string): string {
  return whenFormat.format(new Date(iso));
}
