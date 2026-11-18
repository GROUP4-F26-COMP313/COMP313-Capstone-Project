import type { Pool } from 'pg';
export interface RecordingRecord {
  id: string; session_id: string; captured_by: string; report_id: string | null;
  purpose: 'development' | 'report'; object_key: string;
  size_bytes: number; duration_seconds: number; captured_at: string;
  uploaded_at: string; expires_at: string;
}
export interface RecordingRepository {
  insert(record: RecordingRecord): Promise<void>;
  find(id: string): Promise<RecordingRecord | null>;
}
export function createMemoryRecordingRepository(): RecordingRepository {
  const rows = new Map<string, RecordingRecord>();
  return { async insert(record) { rows.set(record.id, { ...record }); }, async find(id) { const row = rows.get(id); return row ? { ...row } : null; } };
}
export function createPostgresRecordingRepository(pool: Pool): RecordingRepository {
  return {
    async insert(r) {
      await pool.query(`INSERT INTO recording_clips
        (id,session_id,captured_by,report_id,purpose,object_key,size_bytes,duration_seconds,captured_at,uploaded_at,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [r.id,r.session_id,r.captured_by,r.report_id,r.purpose,r.object_key,r.size_bytes,r.duration_seconds,r.captured_at,r.uploaded_at,r.expires_at]);
    },
    async find(id) {
      const result = await pool.query('SELECT * FROM recording_clips WHERE id = $1', [id]);
      if (!result.rows[0]) return null;
      const r = result.rows[0];
      return { ...r, captured_at: new Date(r.captured_at).toISOString(), uploaded_at: new Date(r.uploaded_at).toISOString(), expires_at: new Date(r.expires_at).toISOString() } as RecordingRecord;
    },
  };
}
