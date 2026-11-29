'use client';
import { useEffect, useRef, useState } from 'react';
import type { RecordingClip, RecordingViews, RollingCallRecorder } from './recorder';

export function useCallRecording(active: boolean, views: RecordingViews, holdOnStop: { current: boolean }) {
  const recorder = useRef<RollingCallRecorder | null>(null);
  const pendingCapture = useRef<Promise<RecordingClip> | null>(null);
  const held = useRef<Promise<RecordingClip | null>>(Promise.resolve(null));
  const latestViews = useRef(views);
  const [restart, setRestart] = useState(0);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [seconds, setSeconds] = useState(0);
  useEffect(() => { latestViews.current = views; recorder.current?.update(views); });
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let instance: RollingCallRecorder | undefined;
    void import('./recorder').then(async ({ RollingCallRecorder }) => {
      if (disposed) return;
      instance = new RollingCallRecorder(latestViews.current, stats => {
        if (!disposed) { setSeconds(stats.seconds); setReady(stats.seconds > 1); }
      }, error => { if (!disposed) { setMessage(error); setReady(false); } });
      recorder.current = instance;
      await instance.start();
    }).catch(error => {
      instance?.stop();
      if (!disposed) { setReady(false); setMessage(error instanceof Error ? error.message : 'Evidence recording is unavailable.'); }
    });
    return () => {
      disposed = true;
      if (instance && holdOnStop.current) {
        const pending = instance.capture().catch(() => null);
        held.current = pending;
        void pending.finally(() => instance?.stop());
      } else {
        instance?.stop();
      }
      if (recorder.current === instance) recorder.current = null;
    };
  }, [active, restart, holdOnStop]);
  return {
    ready: ready && active, message, seconds,
    async capture(): Promise<RecordingClip> {
      const current = recorder.current;
      if (!current) throw new Error('Recording is not ready yet.');
      setReady(false);
      // capture() pauses synchronously, before any dialog is rendered.
      const pending = current.capture();
      pendingCapture.current = pending;
      try {
        const clip = await pending;
        if (recorder.current !== current) throw new Error('The call ended before the clip was ready.');
        return clip;
      } finally { if (pendingCapture.current === pending) pendingCapture.current = null; }
    },
    held() { return held.current; },
    discardHeld() { held.current = Promise.resolve(null); },
    async resume() {
      const current = recorder.current;
      await pendingCapture.current?.catch(() => {});
      if (!current || recorder.current !== current) return;
      // Discard the old window and all encoder timestamps. A new recorder only
      // contains media from after closing the dialog, never a stitched gap.
      setReady(false); setSeconds(0); setMessage('');
      setRestart(value => value + 1);
    },
  };
}
