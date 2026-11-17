// Mix sources into mono and transfer 20 ms blocks; no PCM history is kept.
class RecordingAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super(); this.samples = new Float32Array(960); this.used = 0; this.start = 0; this.pending = 0;
    this.port.onmessage = () => { this.pending = Math.max(0, this.pending - 1); };
  }
  process(inputs) {
    const channels = inputs[0];
    const frames = channels?.[0]?.length || 128;
    for (let i = 0; i < frames; i++) {
      if (this.used === 0) this.start = (currentFrame + i) / sampleRate;
      let sample = 0;
      for (const channel of channels || []) sample += channel[i] || 0;
      this.samples[this.used++] = Math.max(-1, Math.min(1, sample / Math.max(1, channels?.length || 0)));
      if (this.used === this.samples.length) {
        const data = this.samples;
        // Keep the message queue bounded even if a background tab is frozen.
        if (this.pending < 4) { this.pending++; this.port.postMessage({ samples: data, timestamp: this.start }, [data.buffer]); }
        this.samples = new Float32Array(960);
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('holathere-recording-audio', RecordingAudioProcessor);
