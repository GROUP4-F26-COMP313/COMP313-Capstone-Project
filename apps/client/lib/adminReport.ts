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
}

export function transcriptLabel(status: AdminReport["transcript"]["status"]) {
  if (status === "ready") return "Transcript ready";
  if (status === "failed") return "Transcription failed";
  return "Transcript pending";
}
