export interface AdminReport {
  id: string;
  session_id: string;
  created_at: string;
  reporter: { id: string; display_name: string };
  subject: { id: string; display_name: string };
  clip: { duration_seconds: number; size_bytes: number; expires_at: string } | null;
  transcript: { status: "pending" | "ready" | "failed"; text: string | null };
  reporter_history: Array<{
    id: string;
    session_id: string;
    subject_id: string;
    subject_display_name: string;
    created_at: string;
  }>;
  decision: "open" | "confirmed" | "dismissed" | "abusive";
  consequence: {
    weight: number;
    misconduct_count: number;
    outcome: "weight" | "warning" | "ban";
    banned_until: string | null;
    warning_gate_open: boolean;
    weight_delta: number;
  };
  removable_tags: Array<{ id: string; tag: string; delta: number }>;
}

export function transcriptLabel(status: AdminReport["transcript"]["status"]) {
  if (status === "ready") return "Transcript ready";
  if (status === "failed") return "Transcription failed";
  return "Transcript pending";
}

export function consequenceHeading(report: AdminReport) {
  if (report.consequence.outcome === "ban") return "Ban";
  if (report.consequence.outcome === "warning") return "Warning";
  return "Weight";
}
