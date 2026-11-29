import { randomUUID } from 'node:crypto';
import { BufferSource, Input, WEBM } from 'mediabunny';
import type { CallSessionRepository } from '../repositories/callSession.repository';
import type { RecordingRecord, RecordingRepository } from '../repositories/recording.repository';
import type { RecordingStorage } from './recordingStorage';

export const MAX_RECORDING_BYTES = 12 * 1024 * 1024;
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class RecordingError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
export interface RecordingOptions {
  repository: RecordingRepository; storage?: RecordingStorage;
  allowDevelopmentUploads?: boolean;
  // Supplied by the Report feature. This MUST validate a persisted report's
  // reporter, subject and session; a browser-supplied report ID is never proof.
  authorizeReport?: (reportId: string, userId: string, sessionId: string) => Promise<boolean>;
  onStored?: (record: RecordingRecord) => Promise<void>;
  now?: () => number;
}
export async function inspectRecording(body: Buffer): Promise<number> {
  if (!body.length || body.length > MAX_RECORDING_BYTES) throw new RecordingError(413, 'RECORDING_TOO_LARGE', 'The recording must be at most 12 MiB.');
  const input = new Input({ source: new BufferSource(body), formats: [WEBM] });
  try {
    const [video, audio, duration] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration()]);
    if (!video || !audio || video.codec !== 'vp8' || audio.codec !== 'opus' || video.displayWidth > 1280 || video.displayHeight > 720 || !Number.isFinite(duration) || duration <= 0 || duration > 60.25) {
      throw new RecordingError(422, 'INVALID_RECORDING', 'Use a VP8/Opus WebM recording with audio and video, at most 60 seconds and 1280×720.');
    }
    return duration;
  } catch (error) {
    if (error instanceof RecordingError) throw error;
    throw new RecordingError(422, 'INVALID_RECORDING', 'The recording could not be read.');
  } finally { input.dispose(); }
}

export function createRecordingService(sessions: CallSessionRepository, options: RecordingOptions) {
  const now = options.now ?? Date.now;
  return {
    developmentUploads: Boolean(options.allowDevelopmentUploads && options.storage),
    async save(userId: string, sessionId: string, body: Buffer, mediaType: string, capturedAt: string, purpose: string, reportId?: string) {
      if (!UUID.test(sessionId)) throw new RecordingError(422, 'INVALID_SESSION', 'Invalid call session.');
      const session = await sessions.find(sessionId);
      if (!session?.participants.some(row => row.user_id === userId)) throw new RecordingError(403, 'NOT_A_PARTICIPANT', 'This call is not available to your account.');
      if (purpose === 'development') {
        if (!options.allowDevelopmentUploads || reportId) throw new RecordingError(403, 'DEVELOPMENT_UPLOADS_DISABLED', 'Development evidence uploads are disabled.');
      } else if (purpose !== 'report' || !reportId || !UUID.test(reportId) || !options.authorizeReport || !await options.authorizeReport(reportId, userId, sessionId)) {
        throw new RecordingError(403, 'REPORT_REQUIRED', 'A stored, authorized misconduct report is required.');
      }
      if (!options.storage) throw new RecordingError(503, 'RECORDING_STORAGE_UNAVAILABLE', 'Evidence storage is not configured. The local buffer still works.');
      const captured = Date.parse(capturedAt);
      const timestamp = now();
      const endedLimit = session.ended_at ? Date.parse(session.ended_at) + 15_000 : Infinity;
      if (mediaType !== 'video/webm' || !Number.isFinite(captured) || captured < Date.parse(session.started_at) - 1000 || captured > timestamp + 5000 || captured < timestamp - 10 * 60 * 1000 || captured > endedLimit) {
        throw new RecordingError(422, 'INVALID_RECORDING', 'The recording timestamp or format is invalid.');
      }
      const duration = await inspectRecording(body);
      const id = randomUUID();
      const record: RecordingRecord = {
        id, session_id: sessionId, captured_by: userId, report_id: reportId ?? null,
        purpose: purpose as 'development' | 'report', object_key: `${purpose}/${sessionId}/${id}.webm`,
        size_bytes: body.length, duration_seconds: duration, captured_at: new Date(captured).toISOString(),
        uploaded_at: new Date(timestamp).toISOString(), expires_at: new Date(timestamp + RETENTION_MS).toISOString(),
      };
      await options.storage.put(record.object_key, body);
      try {
        await options.repository.insert(record);
        await options.onStored?.(record);
      }
      catch (error) { await options.storage.remove(record.object_key).catch(() => {}); throw error; }
      return { id, duration_seconds: duration, size_bytes: body.length, expires_at: record.expires_at };
    },
    async playback(id: string, download: boolean) {
      if (!UUID.test(id)) throw new RecordingError(404, 'RECORDING_NOT_FOUND', 'Recording not found.');
      const row = await options.repository.find(id);
      if (!row) throw new RecordingError(404, 'RECORDING_NOT_FOUND', 'Recording not found.');
      const remaining = Math.floor((Date.parse(row.expires_at) - now()) / 1000);
      if (remaining <= 0) throw new RecordingError(410, 'RECORDING_EXPIRED', 'The recording has expired.');
      if (!options.storage) throw new RecordingError(503, 'RECORDING_STORAGE_UNAVAILABLE', 'Evidence storage is not configured.');
      return { id: row.id, session_id: row.session_id, duration_seconds: row.duration_seconds, size_bytes: row.size_bytes, captured_at: row.captured_at, expires_at: row.expires_at, url: await options.storage.playbackUrl(row.object_key, Math.min(300, remaining), download) };
    },
  };
}
