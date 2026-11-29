import type { Pool } from "pg";

export type ReportOutcome = "dismissed" | "warned" | "banned";

export interface ReportNotice {
  id: string;
  report_id: string;
  reporter_id: string;
  outcome: ReportOutcome;
  created_at: string;
  read_at: string | null;
}

export interface NewReportNotice {
  id: string;
  reportId: string;
  reporterId: string;
  outcome: ReportOutcome;
  createdAt: string;
}

export interface ReportNoticeRepository {
  enqueue(input: NewReportNotice): Promise<ReportNotice>;
  listUnread(reporterId: string): Promise<ReportNotice[]>;
  acknowledge(id: string, reporterId: string, readAt: string): Promise<boolean>;
}

export function createMemoryReportNoticeRepository(): ReportNoticeRepository {
  const notices = new Map<string, ReportNotice>();

  function copy(notice: ReportNotice): ReportNotice {
    return { ...notice };
  }

  return {
    async enqueue(input) {
      const existing = [...notices.values()].find((row) => row.report_id === input.reportId);
      if (existing) return copy(existing);
      const notice: ReportNotice = {
        id: input.id,
        report_id: input.reportId,
        reporter_id: input.reporterId,
        outcome: input.outcome,
        created_at: input.createdAt,
        read_at: null,
      };
      notices.set(notice.id, notice);
      return copy(notice);
    },
    async listUnread(reporterId) {
      return [...notices.values()]
        .filter((row) => row.reporter_id === reporterId && row.read_at === null)
        .sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id))
        .map(copy);
    },
    async acknowledge(id, reporterId, readAt) {
      const notice = notices.get(id);
      if (!notice || notice.reporter_id !== reporterId) return false;
      if (notice.read_at === null) notice.read_at = readAt;
      return true;
    },
  };
}

export function createPostgresReportNoticeRepository(pool: Pool): ReportNoticeRepository {
  return {
    async enqueue(input) {
      await pool.query(
        `INSERT INTO report_outcome_notices (id, report_id, reporter_id, outcome, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (report_id) DO NOTHING`,
        [input.id, input.reportId, input.reporterId, input.outcome, input.createdAt],
      );
      const result = await pool.query<NoticeRow>(
        `SELECT id, report_id, reporter_id, outcome, created_at, read_at
         FROM report_outcome_notices WHERE report_id = $1`,
        [input.reportId],
      );
      const row = result.rows[0];
      if (!row) throw new Error("A report outcome notice was not stored.");
      return mapNotice(row);
    },
    async listUnread(reporterId) {
      const result = await pool.query<NoticeRow>(
        `SELECT id, report_id, reporter_id, outcome, created_at, read_at
         FROM report_outcome_notices
         WHERE reporter_id = $1 AND read_at IS NULL
         ORDER BY created_at, id`,
        [reporterId],
      );
      return result.rows.map(mapNotice);
    },
    async acknowledge(id, reporterId, readAt) {
      const updated = await pool.query(
        `UPDATE report_outcome_notices
         SET read_at = $3
         WHERE id = $1 AND reporter_id = $2 AND read_at IS NULL`,
        [id, reporterId, readAt],
      );
      if ((updated.rowCount ?? 0) === 1) return true;
      const existing = await pool.query<{ reporter_id: string }>(
        `SELECT reporter_id FROM report_outcome_notices WHERE id = $1`,
        [id],
      );
      return existing.rows[0]?.reporter_id === reporterId;
    },
  };
}

interface NoticeRow {
  id: string;
  report_id: string;
  reporter_id: string;
  outcome: ReportOutcome;
  created_at: Date | string;
  read_at: Date | string | null;
}

function mapNotice(row: NoticeRow): ReportNotice {
  return {
    id: row.id,
    report_id: row.report_id,
    reporter_id: row.reporter_id,
    outcome: row.outcome,
    created_at: new Date(row.created_at).toISOString(),
    read_at: row.read_at === null ? null : new Date(row.read_at).toISOString(),
  };
}
