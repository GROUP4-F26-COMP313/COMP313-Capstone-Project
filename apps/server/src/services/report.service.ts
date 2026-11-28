import { ApplicationError } from "../errors";
import type { ReportRepository, StoredReport, TranscriptStatus } from "../repositories/report.repository";
import type { FiledConsequence } from "../utils/misconductRules";
import type { AccountRepository } from "../types";
import type { RecordingStorage } from "./recordingStorage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface PublicReport {
  id: string;
  session_id: string;
  created_at: string;
  reporter: { id: string; display_name: string };
  subject: { id: string; display_name: string };
  decision: "open" | "confirmed" | "dismissed" | "abusive";
  consequence: FiledConsequence;
  clip: { duration_seconds: number; size_bytes: number; expires_at: string } | null;
  transcript: { status: TranscriptStatus; text: string | null };
  reporter_history: Array<{
    id: string;
    session_id: string;
    subject_id: string;
    subject_display_name: string;
    created_at: string;
  }>;
}

export interface ReportClipAccess {
  id: string;
  duration_seconds: number;
  size_bytes: number;
  expires_at: string;
  url: string;
}

interface ReportServiceOptions {
  storage?: RecordingStorage;
  transcribe?: (reportId: string) => Promise<string>;
  now?: () => number;
}

export function createReportService(
  reports: ReportRepository,
  accounts: AccountRepository,
  options: ReportServiceOptions = {},
) {
  const now = options.now ?? Date.now;

  async function present(report: StoredReport, history: StoredReport[]): Promise<PublicReport> {
    const names = new Map<string, string>();
    async function displayName(userId: string) {
      const known = names.get(userId);
      if (known) return known;
      const account = await accounts.getByUserId(userId);
      const name = account?.user.display_name || "Unknown";
      names.set(userId, name);
      return name;
    }
    return {
      id: report.id,
      session_id: report.session_id,
      created_at: report.created_at,
      reporter: { id: report.reporter_id, display_name: await displayName(report.reporter_id) },
      subject: { id: report.subject_id, display_name: await displayName(report.subject_id) },
      decision: report.decision,
      consequence: { ...report.consequence },
      clip: report.clip
        ? {
            duration_seconds: report.clip.duration_seconds,
            size_bytes: report.clip.size_bytes,
            expires_at: report.clip.expires_at,
          }
        : null,
      transcript: { status: report.transcript_status, text: report.transcript_text },
      reporter_history: await Promise.all(history.map(async (item) => ({
        id: item.id,
        session_id: item.session_id,
        subject_id: item.subject_id,
        subject_display_name: await displayName(item.subject_id),
        created_at: item.created_at,
      }))),
    };
  }

  function requireId(id: string) {
    if (!UUID.test(id)) {
      throw new ApplicationError("NOT_FOUND", "Report not found.");
    }
  }

  return {
    async list(): Promise<PublicReport[]> {
      const rows = await reports.list();
      const history = new Map<string, StoredReport[]>();
      for (const row of rows) {
        const group = history.get(row.reporter_id) ?? [];
        group.push(row);
        history.set(row.reporter_id, group);
      }
      return Promise.all(rows.map((row) => present(row, history.get(row.reporter_id) ?? [])));
    },
    async get(id: string): Promise<PublicReport> {
      requireId(id);
      const report = await reports.find(id);
      if (!report) throw new ApplicationError("NOT_FOUND", "Report not found.");
      const history = await reports.listByReporter(report.reporter_id);
      return present(report, history);
    },
    async video(id: string): Promise<ReportClipAccess> {
      requireId(id);
      const report = await reports.find(id);
      if (!report?.clip) throw new ApplicationError("NOT_FOUND", "That report has no retained clip.");
      const remaining = Math.floor((Date.parse(report.clip.expires_at) - now()) / 1000);
      if (remaining <= 0) {
        throw new ApplicationError("RECORDING_EXPIRED", "The recording has expired.");
      }
      if (!options.storage) {
        throw new ApplicationError("RECORDING_STORAGE_UNAVAILABLE", "Evidence storage is not configured.");
      }
      const url = await options.storage.playbackUrl(report.clip.object_key, Math.min(300, remaining), false);
      return {
        id: report.id,
        duration_seconds: report.clip.duration_seconds,
        size_bytes: report.clip.size_bytes,
        expires_at: report.clip.expires_at,
        url,
      };
    },
    async retryTranscript(id: string): Promise<PublicReport> {
      requireId(id);
      const report = await reports.find(id);
      if (!report) throw new ApplicationError("NOT_FOUND", "Report not found.");
      if (!report.clip) throw new ApplicationError("NOT_FOUND", "That report has no retained clip.");
      if (report.transcript_status !== "failed") {
        throw new ApplicationError("CONFLICT", "Only a failed transcript can be retried.");
      }
      const objectKey = report.clip.object_key;
      try {
        const text = (await options.transcribe?.(id))?.trim() ?? "";
        if (!text) {
          throw new ApplicationError("TRANSCRIPT_FAILED", "Transcription failed. The video was kept.");
        }
        const saved = await reports.setTranscript(id, "ready", text);
        if (!saved?.clip || saved.clip.object_key !== objectKey) {
          throw new Error("A transcript retry must keep the retained clip.");
        }
        return present(saved, await reports.listByReporter(saved.reporter_id));
      } catch (error) {
        const current = await reports.find(id);
        if (current?.clip && current.clip.object_key === objectKey && current.transcript_status !== "failed") {
          await reports.setTranscript(id, "failed", null);
        }
        if (error instanceof ApplicationError && error.code === "TRANSCRIPT_FAILED") throw error;
        throw new ApplicationError("TRANSCRIPT_FAILED", "Transcription failed. The video was kept.");
      }
    },
    async confirm(id: string): Promise<PublicReport> {
      requireId(id);
      const report = await reports.find(id);
      if (!report) throw new ApplicationError("NOT_FOUND", "Report not found.");
      if (report.decision !== "open" && report.decision !== "confirmed") {
        throw new ApplicationError("CONFLICT", "This report already has a decision.");
      }
      const before = await accounts.getByUserId(report.subject_id);
      const saved = report.decision === "confirmed" ? report : await reports.decide(id, "confirmed");
      if (!saved) throw new ApplicationError("NOT_FOUND", "Report not found.");
      await assertSubjectUnchanged(before, saved.subject_id);
      return present(saved, await reports.listByReporter(saved.reporter_id));
    },
    async markAbusive(id: string): Promise<PublicReport> {
      requireId(id);
      const report = await reports.find(id);
      if (!report) throw new ApplicationError("NOT_FOUND", "Report not found.");
      if (report.decision !== "open" && report.decision !== "abusive") {
        throw new ApplicationError("CONFLICT", "This report already has a decision.");
      }
      const subjectBefore = await accounts.getByUserId(report.subject_id);
      if (report.decision === "open") {
        const reporter = await accounts.markAbusiveReporter(report.reporter_id);
        if (!reporter) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
      }
      const saved = report.decision === "abusive" ? report : await reports.decide(id, "abusive");
      if (!saved) throw new ApplicationError("NOT_FOUND", "Report not found.");
      await assertSubjectUnchanged(subjectBefore, saved.subject_id);
      return present(saved, await reports.listByReporter(saved.reporter_id));
    },
  };

  async function assertSubjectUnchanged(before: Awaited<ReturnType<AccountRepository["getByUserId"]>>, subjectId: string) {
    const after = await accounts.getByUserId(subjectId);
    if (!before || !after) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
    if (after.profile.weight !== before.profile.weight || after.profile.consecutive_misconduct_reports !== before.profile.consecutive_misconduct_reports) {
      throw new Error("Confirming or marking a report abusive must not change the reported person's weight or misconduct count.");
    }
  }
}
