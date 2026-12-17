import { randomUUID } from "node:crypto";
import { ApplicationError } from "../errors";
import type { ReportClip, ReportRepository, StoredReport, TranscriptStatus } from "../repositories/report.repository";
import {
  createMemoryReportNoticeRepository,
  type ReportNoticeRepository,
  type ReportOutcome,
} from "../repositories/reportNotice.repository";
import type { ReviewRepository } from "../repositories/review.repository";
import type { FiledConsequence } from "../utils/misconductRules";
import type { AccountRepository } from "../types";
import type { CallSessionService } from "./callSession.service";
import type { RecordingStorage } from "./recordingStorage";
import { tagDelta } from "./review.service";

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
  removable_tags: Array<{ id: string; tag: string; delta: number }>;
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
  transcribe?: (reportId: string, objectKey: string) => Promise<string>;
  now?: () => number;
  reviews?: ReviewRepository;
  calls?: CallSessionService;
  notices?: ReportNoticeRepository;
}

export function createReportService(
  reports: ReportRepository,
  accounts: AccountRepository,
  options: ReportServiceOptions = {},
) {
  const now = options.now ?? Date.now;
  const notices = options.notices ?? createMemoryReportNoticeRepository();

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
      removable_tags: await removableTags(report),
    };
  }

  async function removableTags(report: StoredReport) {
    if (!options.reviews) return [];
    const rows = await options.reviews.listBySubjectSession(report.session_id, report.subject_id);
    const tags: Array<{ id: string; tag: string; delta: number }> = [];
    for (const row of rows) {
      for (const tag of row.tags) {
        const delta = tagDelta(tag);
        if (delta == null) continue;
        tags.push({ id: `${row.id}:${tag}`, tag, delta });
      }
    }
    return tags;
  }

  function requireId(id: string) {
    if (!UUID.test(id)) {
      throw new ApplicationError("NOT_FOUND", "Report not found.");
    }
  }

  return {
    async ownHistory(userId: string, cursor: unknown) {
      const before = parseHistoryCursor(cursor);
      const rows = await reports.listBySubject(userId, 21, before);
      const page = rows.slice(0, 20);
      const last = page.at(-1);
      return {
        misconducts: page.map(row => ({
          id: row.id,
          reported_at: row.created_at,
          status: row.decision,
          action: row.decision === "confirmed" ? (row.outcome === "weight" ? (row.weight_delta < 0 ? "reputation" : null) : row.outcome) : null,
        })),
        next_cursor: rows.length > 20 && last
          ? Buffer.from(JSON.stringify({ created_at: last.created_at, id: last.id })).toString("base64url")
          : null,
      };
    },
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
        const text = (await options.transcribe?.(id, objectKey))?.trim() ?? "";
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
      await queueReporterNotice(saved);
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
    async file(reporterId: string, sessionId: string, body: unknown): Promise<{ id: string }> {
      if (!UUID.test(sessionId)) throw new ApplicationError("NOT_FOUND", "Call session not found.");
      const subjectId = parseSubjectId(body);
      const session = await options.calls?.find(sessionId);
      if (!session) throw new ApplicationError("NOT_FOUND", "Call session not found.");
      const people = new Set(session.participants.map((row) => row.user_id));
      if (!people.has(reporterId) || subjectId === reporterId || !people.has(subjectId)) {
        throw new ApplicationError("NOT_A_MATCH", "That person was not in this call.");
      }
      if (await reports.findFiling(sessionId, reporterId, subjectId)) {
        throw new ApplicationError("CONFLICT", "A report for this person on this call already exists.");
      }
      const reviews = options.reviews ? await options.reviews.listBySubjectSession(sessionId, subjectId) : [];
      const reverseGoodSession = reviews.some((row) => row.good_session_bonus);
      const consequence = await accounts.recordMisconductReport(subjectId, now(), reverseGoodSession);
      if (!consequence) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
      const saved = await reports.open({
        id: randomUUID(),
        sessionId,
        reporterId,
        subjectId,
        createdAt: new Date(now()).toISOString(),
        consequence,
      });
      return { id: saved.id };
    },
    async retainClip(reportId: string, clip: ReportClip, reporterId: string, sessionId: string): Promise<StoredReport | null> {
      const report = await reports.find(reportId);
      if (!report || report.reporter_id !== reporterId || report.session_id !== sessionId) return null;
      const saved = report.clip ? report : await reports.attachClip(reportId, clip);
      if (!saved?.clip) return saved;
      return submitTranscript(saved);
    },
    async dismiss(id: string, body: unknown): Promise<PublicReport> {
      requireId(id);
      const removeIds = parseRemoveTagIds(body);
      const report = await reports.find(id);
      if (!report) throw new ApplicationError("NOT_FOUND", "Report not found.");
      if (report.decision !== "open" && report.decision !== "dismissed") {
        throw new ApplicationError("CONFLICT", "This report already has a decision.");
      }
      if (report.decision === "dismissed") {
        await queueReporterNotice(report);
        return present(report, await reports.listByReporter(report.reporter_id));
      }
      const chosen = await chosenTags(report, removeIds);
      const clipKey = report.clip?.object_key ?? null;
      const reversed = await accounts.reverseMisconductReport(report.subject_id, report.consequence);
      if (!reversed) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
      for (const tag of chosen) {
        const removed = await options.reviews?.removeTag(tag.reviewId, tag.tag);
        if (!removed) throw new ApplicationError("VALIDATION_ERROR", "That tag is not on this call.");
        const updated = await accounts.applyWeightDelta(report.subject_id, -tag.delta);
        if (!updated) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
      }
      const saved = await reports.decide(id, "dismissed");
      if (!saved) throw new ApplicationError("NOT_FOUND", "Report not found.");
      if (clipKey && saved.clip?.object_key !== clipKey) {
        throw new Error("Dismissing a report must keep the retained clip.");
      }
      await queueReporterNotice(saved);
      return present(saved, await reports.listByReporter(saved.reporter_id));
    },
    async listNotices(reporterId: string) {
      const rows = await notices.listUnread(reporterId);
      return rows.map((row) => ({
        id: row.id,
        report_id: row.report_id,
        outcome: row.outcome,
        created_at: row.created_at,
      }));
    },
    async acknowledgeNotice(reporterId: string, id: string) {
      if (!UUID.test(id)) throw new ApplicationError("NOT_FOUND", "That update was not found.");
      const saved = await notices.acknowledge(id, reporterId, new Date(now()).toISOString());
      if (!saved) throw new ApplicationError("NOT_FOUND", "That update was not found.");
    },
  };

  async function submitTranscript(report: StoredReport): Promise<StoredReport> {
    if (!report.clip || report.transcript_status === "ready" || !options.transcribe) return report;
    const objectKey = report.clip.object_key;
    try {
      const text = (await options.transcribe(report.id, objectKey))?.trim() ?? "";
      if (!text) throw new Error("empty");
      return (await reports.setTranscript(report.id, "ready", text)) ?? report;
    } catch {
      return (await reports.setTranscript(report.id, "failed", null)) ?? report;
    }
  }

  async function queueReporterNotice(report: StoredReport) {
    const outcome = reporterOutcome(report);
    if (!outcome) return;
    await notices.enqueue({
      id: randomUUID(),
      reportId: report.id,
      reporterId: report.reporter_id,
      outcome,
      createdAt: new Date(now()).toISOString(),
    });
  }

  async function chosenTags(report: StoredReport, ids: string[]) {
    const available = new Map((await removableTags(report)).map((tag) => [tag.id, tag]));
    return ids.map((id) => {
      const found = available.get(id);
      if (!found) throw new ApplicationError("VALIDATION_ERROR", "That tag is not on this call.");
      const reviewId = id.slice(0, id.length - found.tag.length - 1);
      return { reviewId, tag: found.tag, delta: found.delta };
    });
  }

  async function assertSubjectUnchanged(before: Awaited<ReturnType<AccountRepository["getByUserId"]>>, subjectId: string) {
    const after = await accounts.getByUserId(subjectId);
    if (!before || !after) throw new ApplicationError("USER_NOT_FOUND", "That person does not exist.");
    if (after.profile.weight !== before.profile.weight || after.profile.consecutive_misconduct_reports !== before.profile.consecutive_misconduct_reports) {
      throw new Error("Confirming or marking a report abusive must not change the reported person's weight or misconduct count.");
    }
  }
}

function reporterOutcome(report: StoredReport): ReportOutcome | null {
  if (report.decision === "dismissed") return "dismissed";
  if (report.decision === "confirmed" && report.consequence.outcome === "warning") return "warned";
  if (report.decision === "confirmed" && report.consequence.outcome === "ban") return "banned";
  return null;
}

function parseHistoryCursor(value: unknown): { created_at: string; id: string } | undefined {
  if (value === undefined) return undefined;
  try {
    if (typeof value !== "string" || value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.created_at !== "string" || !Number.isFinite(Date.parse(parsed.created_at)) || typeof parsed.id !== "string" || !UUID.test(parsed.id)) throw new Error();
    return { created_at: new Date(parsed.created_at).toISOString(), id: parsed.id };
  } catch {
    throw new ApplicationError("VALIDATION_ERROR", "The history page is invalid. Refresh your history and try again.");
  }
}

function parseSubjectId(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApplicationError("VALIDATION_ERROR", "A subject is required.");
  }
  const subjectId = (body as { subject_id?: unknown }).subject_id;
  if (typeof subjectId !== "string" || !UUID.test(subjectId)) {
    throw new ApplicationError("VALIDATION_ERROR", "A subject is required.");
  }
  return subjectId;
}

function parseRemoveTagIds(body: unknown): string[] {
  if (body == null) return [];
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new ApplicationError("VALIDATION_ERROR", "Dismiss accepts remove_tag_ids.");
  }
  const ids = (body as { remove_tag_ids?: unknown }).remove_tag_ids;
  if (ids == null) return [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || id.length === 0)) {
    throw new ApplicationError("VALIDATION_ERROR", "remove_tag_ids must be a list of tag ids.");
  }
  if (new Set(ids).size !== ids.length) {
    throw new ApplicationError("VALIDATION_ERROR", "A tag can be removed once.");
  }
  return ids;
}
