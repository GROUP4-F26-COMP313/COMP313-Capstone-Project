'use client';
import { useEffect, useRef, useState } from 'react';
import { blockConfirmation } from '@/lib/blockConfirmation';
import type { RecordingClip } from '@/lib/recording/recorder';

export default function RecordingEvidence({ matchId, subjectId, capture, onClose, onSubmitted }: {
  matchId: string; subjectId?: string; capture: Promise<RecordingClip>; onClose: () => void; onSubmitted: (leaveCall: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reportId = useRef<string | null>(null);
  const [clip, setClip] = useState<RecordingClip | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [leaveCall, setLeaveCall] = useState(false);
  const [blockUser, setBlockUser] = useState(false);
  const [blockedNotice, setBlockedNotice] = useState('');
  useEffect(() => {
    const element = dialog.current; element?.showModal();
    let disposed = false;
    void capture.then(result => {
      if (!disposed) setClip(result);
    }).catch(error => { if (!disposed) setError(error instanceof Error ? error.message : 'Could not prepare the report recording.'); });
    return () => { disposed = true; element?.close(); };
  }, [capture]);
  async function submit() {
    if (!clip || saving) return;
    setSaving(true); setError('');
    let didBlock = false;
    try {
      if (blockUser) {
        const blockResponse = await fetch('/api/blocks', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: subjectId }),
        });
        const blocked = await blockResponse.json().catch(() => null) as { message?: string } | null;
        if (!blockResponse.ok) throw new Error(blocked?.message || 'This person could not be blocked.');
        didBlock = true;
        setBlockedNotice(blockConfirmation(subjectName));
      }
      const contextResponse = await fetch(`/api/matches/${encodeURIComponent(matchId)}/recording-context`, { credentials: 'include', cache: 'no-store' });
      const context = await contextResponse.json();
      if (!contextResponse.ok || !context.session_id) throw new Error(context.message || 'This call is no longer available.');
      if (!context.development_uploads) throw new Error('Reporting is not available right now. Please try again later.');
      if (subjectId) {
        const filed = await fetch(`/api/calls/${encodeURIComponent(context.session_id)}/report`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subject_id: subjectId }),
        });
        const report = await filed.json().catch(() => null) as { id?: string; message?: string } | null;
        if (filed.status !== 409 && (!filed.ok || !report?.id)) throw new Error(report?.message || 'The report could not be filed.');
      }
      const response = await fetch(`/api/calls/${context.session_id}/recordings?purpose=development`, {
        if (filed.status === 409) throw new Error('You already reported this person.');
        if (!filed.ok || !report?.id) throw new Error(report?.message || 'The report could not be filed.');
        id = report.id;
        reportId.current = id;
      }
      const response = await fetch(`/api/calls/${encodeURIComponent(context.session_id)}/recordings?purpose=report&report_id=${encodeURIComponent(id)}`, {
        method: 'POST', credentials: 'include', headers: {
          'Content-Type': clip.blob.type || 'video/webm',
          'X-Recording-Captured-At': clip.capturedAt,
        }, body: clip.blob,
      });
      if (!response.ok) throw new Error('The report recording could not be saved. Please try again.');
      onSubmitted(leaveCall);
    } catch (error) { setError(error instanceof Error ? error.message : 'The report recording could not be saved. Please try again.'); }
    finally { setSaving(false); }
  }
  return <dialog ref={dialog} className="recording-evidence" aria-labelledby="recording-title" onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <header><h2 id="recording-title">Report user</h2><button type="button" aria-label="Close report" disabled={saving} onClick={onClose}>×</button></header>
    <p className="recording-disclosure">Up to the last 60 seconds before you pressed Report have been recorded and will be included with your report.</p>
    {!clip && !error && <p role="status">Preparing report recording…</p>}
    <label className="recording-leave"><input type="checkbox" name="leave" checked={leaveCall} disabled={saving} onChange={event => setLeaveCall(event.target.checked)} />Leave this call</label>
    <label className="recording-block"><input type="checkbox" name="block" checked={blockUser} disabled={saving} onChange={event => setBlockUser(event.target.checked)} />Block {subjectName}</label>
    {blockedNotice && <p role="status">{blockedNotice}</p>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={saving} onClick={onClose}>Back</button><button type="button" onClick={() => { void submit(); }} disabled={!clip || saving}>{saving ? 'Submitting…' : 'Report user'}</button></footer>
  </dialog>;
}
