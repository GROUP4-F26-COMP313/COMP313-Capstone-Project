export interface FeedbackTagSummary {
  tag: string;
  count: number;
  sentiment: "positive" | "negative";
}

export interface MisconductEntry {
  id: string;
  reported_at: string;
  status: "open" | "confirmed" | "dismissed" | "abusive";
  action: "reputation" | "warning" | "ban" | null;
}

export interface MisconductPage {
  misconducts: MisconductEntry[];
  next_cursor: string | null;
}

export async function fetchMisconductHistory(cursor: string | null, signal: AbortSignal) {
  const query = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
  const response = await fetch("/api/profile/misconducts" + query, {
    credentials: "include", cache: "no-store", signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("We couldn’t load your conduct history. Please try again.");
  return await response.json() as MisconductPage;
}
