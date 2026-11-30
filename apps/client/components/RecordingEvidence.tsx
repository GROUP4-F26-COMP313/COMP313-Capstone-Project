'use client';
import { useEffect, useRef, useState } from 'react';
import type { RecordingClip } from '@/lib/recording/recorder';
import { offerLeaveGroups } from '@/lib/leaveGroupsOffer';

// The report is what matters; the clip is supporting evidence. Once the report
// is sent the panel asks what to do next (17.7, 17.8, 18.2), even if the clip
// could not be saved. Blocking always leaves the call, and is offered whenever
// something has gone wrong so leaving never depends on the report or storage.
export default function RecordingEvidence({ matchId, subjectId, subjectName, capture, onClose, onSubmitted }: {
  matchId: string;
  subjectId: string;
  subjectName: string;
  capture: Promise<RecordingClip>;
  onClose: () => void;
  onSubmitted: (blocked: boolean, leaveCall: boolean, clipSaved: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const reportId = useRef<string | null>(null);
  const sessionId = useRef<string | null>(null);
  const [clip, setClip] = useState<RecordingClip | null>(null);
  // The clip could not be prepared at all; the report can still be sent.
  const [captureFailed, setCaptureFailed] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [reported, setReported] = useState(false);
  const [clipSaved, setClipSaved] = useState(false);
  const [blocking, setBlocking] = useState(false);
  useEffect(() => {
    const element = dialog.current; element?.showModal();
    let disposed = false;
    void capture.then(result => {
      if (!disposed) setClip(result);
    }).catch(error => {
      if (disposed) return;
      setCaptureFailed(true);
      setError(error instanceof Error ? error.message : 'Could not prepare the report recording.');
    });
    return () => { disposed = true; element?.close(); };
  }, [capture]);

  async function uploadClip(): Promise<boolean> {
    if (!clip || !sessionId.current || !reportId.current) return false;
    const response = await fetch(`/api/calls/${encodeURIComponent(sessionId.current)}/recordings?purpose=report&report_id=${encodeURIComponent(reportId.current)}`, {
      method: 'POST', credentials: 'include', headers: {
        'Content-Type': clip.blob.type || 'video/webm',
        'X-Recording-Captured-At': clip.capturedAt,
      }, body: clip.blob,
    }).catch(() => null);
    return Boolean(response?.ok);
  }

  // Step 1: file the report. A failure here keeps the panel on step 1.
  async function submit() {
    if ((!clip && !captureFailed) || saving) return;
    setSaving(true); setError('');
    try {
      if (!reportId.current) {
        const contextResponse = await fetch(`/api/matches/${encodeURIComponent(matchId)}/recording-context`, { credentials: 'include', cache: 'no-store' });
        const context = await contextResponse.json().catch(() => null) as { session_id?: string; message?: string } | null;
        if (!contextResponse.ok || !context?.session_id) throw new Error(context?.message || 'This call is no longer available.');
        sessionId.current = context.session_id;
        const filed = await fetch(`/api/calls/${encodeURIComponent(context.session_id)}/report`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subject_id: subjectId }),
        });
        const report = await filed.json().catch(() => null) as { id?: string; message?: string } | null;
        if (filed.status === 409) throw new Error('You already reported this person.');
        if (!filed.ok || !report?.id) throw new Error(report?.message || 'The report could not be sent.');
        reportId.current = report.id;
      }
      // Step 2: the report is sent. The clip is attached if it can be.
      setClipSaved(await uploadClip());
      setReported(true);
    } catch (error) { setError(error instanceof Error ? error.message : 'The report could not be sent.'); }
    finally { setSaving(false); }
  }

  async function retryClip() {
    if (saving) return;
    setSaving(true);
    setClipSaved(await uploadClip());
    setSaving(false);
  }

  async function blockAndLeave() {
    if (blocking) return;
    setBlocking(true); setError('');
    try {
      const response = await fetch('/api/blocks', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: subjectId }),
      });
      const body = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(body?.message || 'This person could not be blocked.');
      offerLeaveGroups(body);
      onSubmitted(true, true, clipSaved);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'This person could not be blocked.');
      setBlocking(false);
    }
  }

  const busy = saving || blocking;
  // Closing the panel after a report means "Keep talking".
  const close = () => { if (busy) return; if (reported) onSubmitted(false, false, clipSaved); else onClose(); };
  const blockButton = <button type="button" className="recording-block-leave" disabled={busy} onClick={() => { void blockAndLeave(); }}>{blocking ? 'Blocking…' : 'Block and Leave'}</button>;
  // Step 1 offers Block and Leave once something has gone wrong.
  const offerBlock = Boolean(error) || captureFailed;

  // One dialog for both steps, so it stays open as a modal when the content changes.
  return <dialog ref={dialog} className="recording-evidence" aria-labelledby="recording-title" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="recording-title">{reported ? 'Report sent' : 'Report user'}</h2><button type="button" aria-label={reported ? 'Close' : 'Close report'} disabled={busy} onClick={close}>×</button></header>
    {reported ? <>
      {clipSaved
        ? <p>What would you like to do?</p>
        : <p role="status" className="recording-clip-missing">Your report was sent, but the recording couldn&apos;t be saved.{clip ? '' : ' It could not be prepared on this device.'}</p>}
      {error && <p role="alert">{error}</p>}
      <footer className="recording-next">
        {blockButton}
        <button type="button" disabled={busy} onClick={() => onSubmitted(false, true, clipSaved)}>Leave</button>
        <button type="button" disabled={busy} onClick={() => onSubmitted(false, false, clipSaved)}>Keep talking</button>
        {!clipSaved && clip && <button type="button" className="recording-retry" disabled={busy} onClick={() => { void retryClip(); }}>{saving ? 'Saving…' : 'Try again'}</button>}
      </footer>
      <p className="recording-next-note">Blocking {subjectName} ends this call. You won&apos;t be matched again.</p>
    </> : <>
      <p className="recording-disclosure">Up to the last 60 seconds before you pressed Report have been recorded and will be included with your report.</p>
      {!clip && !captureFailed && <p role="status">Preparing report recording…</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={busy} onClick={onClose}>Back</button>
        {offerBlock && blockButton}
        <button type="button" onClick={() => { void submit(); }} disabled={(!clip && !captureFailed) || busy}>{saving ? 'Submitting…' : 'Report user'}</button>
      </footer>
    </>}
  </dialog>;
}
