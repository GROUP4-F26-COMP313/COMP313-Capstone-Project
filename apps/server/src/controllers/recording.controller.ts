import type { NextFunction, Request, Response } from 'express';
import type { MatchRepository } from '../repositories/match.repository';
import { createRecordingService, RecordingError, type RecordingOptions } from '../services/recording.service';
import type { CallSessionRepository } from '../repositories/callSession.repository';

export function createRecordingController(sessions: CallSessionRepository, options: RecordingOptions, matches: MatchRepository, records: Map<string, Promise<string>>) {
  const service = createRecordingService(sessions, options);
  const errorResponse = (error: unknown, res: Response) => {
    const known = error instanceof RecordingError;
    res.status(known ? error.status : 503).json({ error_code: known ? error.code : 'RECORDING_UNAVAILABLE', message: known ? error.message : 'Evidence storage is temporarily unavailable. Try again.', request_id: res.locals.requestId });
  };
  return {
    async context(req: Request, res: Response) {
      try {
        const match = matches.get(res.locals.account.user.id);
        const pending = records.get(req.params.matchId);
        if (!match || match.id !== req.params.matchId || !pending) throw new RecordingError(403, 'NOT_A_PARTICIPANT', 'This active call is not available to your account.');
        res.set('Cache-Control', 'no-store').json({ session_id: await pending, development_uploads: service.developmentUploads });
      } catch (error) { errorResponse(error, res); }
    },
    async upload(req: Request, res: Response) {
      try {
        if (!Buffer.isBuffer(req.body)) throw new RecordingError(422, 'INVALID_RECORDING', 'Send a video/webm request body.');
        const result = await service.save(res.locals.account.user.id, req.params.sessionId, req.body, req.get('content-type')?.split(';')[0] ?? '', req.get('x-recording-captured-at') ?? '', String(req.query.purpose ?? 'report'), typeof req.query.report_id === 'string' ? req.query.report_id : undefined);
        res.set('Cache-Control', 'no-store').status(201).json(result);
      } catch (error) { errorResponse(error, res); }
    },
    async playback(req: Request, res: Response) {
      try { res.set('Cache-Control', 'no-store').json(await service.playback(req.params.id, req.query.download === '1')); }
      catch (error) { errorResponse(error, res); }
    },
    uploadError(error: unknown, _req: Request, res: Response, next: NextFunction) {
      if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') {
        errorResponse(new RecordingError(413, 'RECORDING_TOO_LARGE', 'The recording must be at most 12 MiB.'), res);
      } else next(error);
    },
  };
}
