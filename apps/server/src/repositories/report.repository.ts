import type { Pool } from "pg";
import { ApplicationError } from "../errors";
import type { FiledConsequence, FiledOutcome } from "../utils/misconductRules";

export type TranscriptStatus = "pending" | "ready" | "failed";
export type ReportDecision = "open" | "confirmed" | "dismissed" | "abusive";

export interface ReportClip {
  object_key: string;
  duration_seconds: number;
  size_bytes: number;
  expires_at: string;
}

export interface StoredReport {
  id: string;
  session_id: string;
  reporter_id: string;
  subject_id: string;
  created_at: string;
  decision: ReportDecision;
  consequence: FiledConsequence;
  clip: ReportClip | null;
  transcript_status: TranscriptStatus;
  transcript_text: string | null;
}

export interface NewReport {
  id: string;
  sessionId: string;
  reporterId: string;
  subjectId: string;
  createdAt: string;
  clip: ReportClip;
  transcriptStatus: TranscriptStatus;
  transcriptText: string | null;
  consequence: FiledConsequence;
}

export interface OpenReport {
  id: string;
  sessionId: string;
  reporterId: string;
  subjectId: string;
  createdAt: string;
  consequence: FiledConsequence;
}

export interface ReportRepository {
  save(input: NewReport): Promise<StoredReport>;
  open(input: OpenReport): Promise<StoredReport>;
  attachClip(id: string, clip: ReportClip): Promise<StoredReport | null>;
  hasSubjectReport(sessionId: string, subjectId: string): Promise<boolean>;
  findFiling(sessionId: string, reporterId: string, subjectId: string): Promise<StoredReport | null>;
  find(id: string): Promise<StoredReport | null>;
  list(): Promise<StoredReport[]>;
  listByReporter(reporterId: string): Promise<StoredReport[]>;
  listBySubject(subjectId: string, limit: number, before?: ReportHistoryCursor): Promise<ReportHistoryRecord[]>;
  setTranscript(id: string, status: TranscriptStatus, text: string | null): Promise<StoredReport | null>;
  decide(id: string, decision: Exclude<ReportDecision, "open">): Promise<StoredReport | null>;
}

export interface ReportHistoryCursor {
  created_at: string;
  id: string;
}

export interface ReportHistoryRecord extends ReportHistoryCursor {
  decision: ReportDecision;
  outcome: FiledOutcome;
  weight_delta: number;
}

export function createMemoryReportRepository(): ReportRepository {
  const reports = new Map<string, StoredReport>();

  function copy(report: StoredReport): StoredReport {
    return {
      ...report,
      consequence: { ...report.consequence },
      clip: report.clip ? { ...report.clip } : null,
    };
  }

  function byNewest(rows: StoredReport[]) {
    return [...rows].sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
  }

  return {
    async save(input) {
      assertTranscript(input.transcriptStatus, input.transcriptText);
      if ([...reports.values()].some((row) => row.id === input.id || (
        row.session_id === input.sessionId && row.reporter_id === input.reporterId && row.subject_id === input.subjectId
      ))) {
        throw new ApplicationError("CONFLICT", "A report for this person on this call already exists.");
      }
      const report: StoredReport = {
        id: input.id,
        session_id: input.sessionId,
        reporter_id: input.reporterId,
        subject_id: input.subjectId,
        created_at: input.createdAt,
        decision: "open",
        consequence: { ...input.consequence },
        clip: { ...input.clip },
        transcript_status: input.transcriptStatus,
        transcript_text: input.transcriptText,
      };
      reports.set(report.id, report);
      return copy(report);
    },
    async open(input) {
      if ([...reports.values()].some((row) => row.id === input.id || (
        row.session_id === input.sessionId && row.reporter_id === input.reporterId && row.subject_id === input.subjectId
      ))) {
        throw new ApplicationError("CONFLICT", "A report for this person on this call already exists.");
      }
      const report: StoredReport = {
        id: input.id,
        session_id: input.sessionId,
        reporter_id: input.reporterId,
        subject_id: input.subjectId,
        created_at: input.createdAt,
        decision: "open",
        consequence: { ...input.consequence },
        clip: null,
        transcript_status: "pending",
        transcript_text: null,
      };
      reports.set(report.id, report);
      return copy(report);
    },
    async attachClip(id, clip) {
      const report = reports.get(id);
      if (!report) return null;
      if (!report.clip) {
        report.clip = { ...clip };
        report.transcript_status = "pending";
        report.transcript_text = null;
      }
      return copy(report);
    },
    async hasSubjectReport(sessionId, subjectId) {
      return [...reports.values()].some((row) => row.session_id === sessionId && row.subject_id === subjectId);
    },
    async findFiling(sessionId, reporterId, subjectId) {
      const report = [...reports.values()].find((row) => row.session_id === sessionId && row.reporter_id === reporterId && row.subject_id === subjectId);
      return report ? copy(report) : null;
    },
    async find(id) {
      const report = reports.get(id);
      return report ? copy(report) : null;
    },
    async list() {
      return byNewest([...reports.values()]).map(copy);
    },
    async listByReporter(reporterId) {
      return byNewest([...reports.values()].filter((row) => row.reporter_id === reporterId)).map(copy);
    },
    async listBySubject(subjectId, limit, before) {
      return byNewest([...reports.values()].filter(row => row.subject_id === subjectId))
        .filter(row => !before || row.created_at < before.created_at || (row.created_at === before.created_at && row.id < before.id))
        .slice(0, limit)
        .map(row => ({ id: row.id, created_at: row.created_at, decision: row.decision, outcome: row.consequence.outcome, weight_delta: row.consequence.weight_delta }));
    },
    async setTranscript(id, status, text) {
      assertTranscript(status, text);
      const report = reports.get(id);
      if (!report?.clip) return null;
      report.transcript_status = status;
      report.transcript_text = text;
      return copy(report);
    },
    async decide(id, decision) {
      const report = reports.get(id);
      if (!report) return null;
      if (report.decision === decision) return copy(report);
      if (report.decision !== "open") {
        throw new ApplicationError("CONFLICT", "This report already has a decision.");
      }
      report.decision = decision;
      return copy(report);
    },
  };
}

export function createPostgresReportRepository(pool: Pool): ReportRepository {
  return {
    async save(input) {
      assertTranscript(input.transcriptStatus, input.transcriptText);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `INSERT INTO misconduct_reports (
             id, session_id, reporter_id, subject_id, created_at,
             decision, filed_weight, filed_misconduct_count, filed_outcome, filed_weight_delta, filed_banned_until,
             prior_weight, prior_misconduct_count, prior_warning_gate_open, prior_banned_until,
             prior_guidelines_version_accepted, prior_guidelines_accepted_at
           ) VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            input.id,
            input.sessionId,
            input.reporterId,
            input.subjectId,
            input.createdAt,
            input.consequence.weight,
            input.consequence.misconduct_count,
            input.consequence.outcome,
            input.consequence.weight_delta,
            input.consequence.banned_until,
            input.consequence.prior_weight,
            input.consequence.prior_misconduct_count,
            input.consequence.prior_warning_gate_open,
            input.consequence.prior_banned_until,
            input.consequence.prior_guidelines_version_accepted,
            input.consequence.prior_guidelines_accepted_at,
          ],
        );
        await client.query(
          `INSERT INTO retained_media (
             report_id, video_object_key, duration_seconds, size_bytes, expires_at, transcript_text, transcript_status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            input.id,
            input.clip.object_key,
            input.clip.duration_seconds,
            input.clip.size_bytes,
            input.clip.expires_at,
            input.transcriptText,
            input.transcriptStatus,
          ],
        );
        await client.query("COMMIT");
        return {
          id: input.id,
          session_id: input.sessionId,
          reporter_id: input.reporterId,
          subject_id: input.subjectId,
          created_at: input.createdAt,
          decision: "open",
          consequence: { ...input.consequence },
          clip: { ...input.clip },
          transcript_status: input.transcriptStatus,
          transcript_text: input.transcriptText,
        };
      } catch (error) {
        await client.query("ROLLBACK");
        if (isUniqueViolation(error)) {
          throw new ApplicationError("CONFLICT", "A report for this person on this call already exists.");
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async open(input) {
      try {
        await pool.query(
          `INSERT INTO misconduct_reports (
             id, session_id, reporter_id, subject_id, created_at,
             decision, filed_weight, filed_misconduct_count, filed_outcome, filed_weight_delta, filed_banned_until,
             prior_weight, prior_misconduct_count, prior_warning_gate_open, prior_banned_until,
             prior_guidelines_version_accepted, prior_guidelines_accepted_at
           ) VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            input.id,
            input.sessionId,
            input.reporterId,
            input.subjectId,
            input.createdAt,
            input.consequence.weight,
            input.consequence.misconduct_count,
            input.consequence.outcome,
            input.consequence.weight_delta,
            input.consequence.banned_until,
            input.consequence.prior_weight,
            input.consequence.prior_misconduct_count,
            input.consequence.prior_warning_gate_open,
            input.consequence.prior_banned_until,
            input.consequence.prior_guidelines_version_accepted,
            input.consequence.prior_guidelines_accepted_at,
          ],
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApplicationError("CONFLICT", "A report for this person on this call already exists.");
        }
        throw error;
      }
      const saved = await this.find(input.id);
      if (!saved) throw new ApplicationError("NOT_FOUND", "Report not found.");
      return saved;
    },
    async attachClip(id, clip) {
      const current = await this.find(id);
      if (!current) return null;
      if (current.clip) return current;
      await pool.query(
        `INSERT INTO retained_media (
           report_id, video_object_key, duration_seconds, size_bytes, expires_at, transcript_text, transcript_status
         ) VALUES ($1, $2, $3, $4, $5, NULL, 'pending')`,
        [id, clip.object_key, clip.duration_seconds, clip.size_bytes, clip.expires_at],
      );
      return this.find(id);
    },
    async hasSubjectReport(sessionId, subjectId) {
      const result = await pool.query(
        `SELECT 1 FROM misconduct_reports WHERE session_id = $1 AND subject_id = $2 LIMIT 1`,
        [sessionId, subjectId],
      );
      return (result.rowCount ?? 0) > 0;
    },
    async findFiling(sessionId, reporterId, subjectId) {
      const result = await pool.query(
        SELECT_REPORT + " WHERE r.session_id = $1 AND r.reporter_id = $2 AND r.subject_id = $3",
        [sessionId, reporterId, subjectId],
      );
      return result.rows[0] ? mapRow(result.rows[0]) : null;
    },
    async find(id) {
      const result = await pool.query(SELECT_REPORT + " WHERE r.id = $1", [id]);
      return result.rows[0] ? mapRow(result.rows[0]) : null;
    },
    async list() {
      const result = await pool.query(SELECT_REPORT + " ORDER BY r.created_at DESC, r.id DESC");
      return result.rows.map(mapRow);
    },
    async listByReporter(reporterId) {
      const result = await pool.query(
        SELECT_REPORT + " WHERE r.reporter_id = $1 ORDER BY r.created_at DESC, r.id DESC",
        [reporterId],
      );
      return result.rows.map(mapRow);
    },
    async listBySubject(subjectId, limit, before) {
      const result = await pool.query<{ id: string; created_at: Date; decision: ReportDecision; filed_outcome: FiledOutcome; filed_weight_delta: number }>(
        `SELECT id, created_at, decision, filed_outcome, filed_weight_delta FROM misconduct_reports
         WHERE subject_id = $1
           AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
         ORDER BY created_at DESC, id DESC LIMIT $4`,
        [subjectId, before?.created_at ?? null, before?.id ?? null, limit],
      );
      return result.rows.map(row => ({ id: row.id, created_at: new Date(row.created_at).toISOString(), decision: row.decision, outcome: row.filed_outcome, weight_delta: row.filed_weight_delta }));
    },
    async setTranscript(id, status, text) {
      assertTranscript(status, text);
      const result = await pool.query(
        `UPDATE retained_media
         SET transcript_status = $2, transcript_text = $3
         WHERE report_id = $1`,
        [id, status, text],
      );
      if ((result.rowCount ?? 0) === 0) return null;
      return this.find(id);
    },
    async decide(id, decision) {
      const updated = await pool.query(
        `UPDATE misconduct_reports SET decision = $2 WHERE id = $1 AND decision = 'open'`,
        [id, decision],
      );
      if ((updated.rowCount ?? 0) === 1) return this.find(id);
      const current = await this.find(id);
      if (!current) return null;
      if (current.decision === decision) return current;
      throw new ApplicationError("CONFLICT", "This report already has a decision.");
    },
  };
}

const SELECT_REPORT = `SELECT
  r.id, r.session_id, r.reporter_id, r.subject_id, r.created_at, r.decision,
  r.filed_weight, r.filed_misconduct_count, r.filed_outcome, r.filed_weight_delta, r.filed_banned_until,
  r.prior_weight, r.prior_misconduct_count, r.prior_warning_gate_open, r.prior_banned_until,
  r.prior_guidelines_version_accepted, r.prior_guidelines_accepted_at,
  m.video_object_key, m.duration_seconds, m.size_bytes, m.expires_at,
  m.transcript_text, m.transcript_status
FROM misconduct_reports r
LEFT JOIN retained_media m ON m.report_id = r.id`;

interface ReportRow {
  id: string;
  session_id: string;
  reporter_id: string;
  subject_id: string;
  created_at: Date | string;
  decision: ReportDecision;
  filed_weight: number | string;
  filed_misconduct_count: number | string;
  filed_outcome: FiledOutcome;
  filed_weight_delta: number | string;
  filed_banned_until: Date | string | null;
  prior_weight: number | string;
  prior_misconduct_count: number | string;
  prior_warning_gate_open: boolean;
  prior_banned_until: Date | string | null;
  prior_guidelines_version_accepted: number | null;
  prior_guidelines_accepted_at: Date | string | null;
  video_object_key: string | null;
  duration_seconds: number | string | null;
  size_bytes: number | string | null;
  expires_at: Date | string | null;
  transcript_text: string | null;
  transcript_status: TranscriptStatus | null;
}

function mapRow(row: ReportRow): StoredReport {
  return {
    id: row.id,
    session_id: row.session_id,
    reporter_id: row.reporter_id,
    subject_id: row.subject_id,
    created_at: new Date(row.created_at).toISOString(),
    decision: row.decision,
    consequence: {
      weight: Number(row.filed_weight),
      misconduct_count: Number(row.filed_misconduct_count),
      outcome: row.filed_outcome,
      banned_until: row.filed_banned_until ? new Date(row.filed_banned_until).toISOString() : null,
      warning_gate_open: row.filed_outcome === "warning",
      weight_delta: Number(row.filed_weight_delta),
      prior_weight: Number(row.prior_weight),
      prior_misconduct_count: Number(row.prior_misconduct_count),
      prior_warning_gate_open: row.prior_warning_gate_open,
      prior_banned_until: row.prior_banned_until ? new Date(row.prior_banned_until).toISOString() : null,
      prior_guidelines_version_accepted: row.prior_guidelines_version_accepted,
      prior_guidelines_accepted_at: row.prior_guidelines_accepted_at ? new Date(row.prior_guidelines_accepted_at).toISOString() : null,
    },
    clip: row.video_object_key && row.expires_at && row.duration_seconds != null && row.size_bytes != null
      ? {
          object_key: row.video_object_key,
          duration_seconds: Number(row.duration_seconds),
          size_bytes: Number(row.size_bytes),
          expires_at: new Date(row.expires_at).toISOString(),
        }
      : null,
    transcript_status: row.transcript_status ?? "pending",
    transcript_text: row.transcript_text,
  };
}

function assertTranscript(status: TranscriptStatus, text: string | null) {
  const ready = status === "ready" && typeof text === "string" && text.trim().length > 0;
  const empty = status !== "ready" && text === null;
  if (!ready && !empty) {
    throw new ApplicationError("VALIDATION_ERROR", "A transcript is stored only when it is ready.");
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
