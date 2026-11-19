import { BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Output, WebMOutputFormat } from 'mediabunny';
import { BUFFER_SECONDS, PacketWindow } from './packet-window';

export interface RecordingViews {
  local: MediaStream | null; remote: MediaStream | null;
  localScreen: MediaStream | null; remoteScreen: MediaStream | null;
  localName: string; remoteName: string;
  localVideoEnabled?: boolean; remoteVideoEnabled?: boolean;
  localSharing: boolean; remoteSharing: boolean;
}
export interface RecordingClip { blob: Blob; duration: number; capturedAt: string; startedAt: string }
export interface RecorderStats { seconds: number; bytes: number }
const WIDTH = 960, HEIGHT = 540, FPS = 15;

export class RollingCallRecorder {
  private video = new PacketWindow<EncodedPacket>();
  private audio = new PacketWindow<EncodedPacket>();
  private videoEncoder?: VideoEncoder;
  private audioEncoder?: AudioEncoder;
  private videoMeta?: EncodedVideoChunkMetadata;
  private audioMeta?: EncodedAudioChunkMetadata;
  private context?: AudioContext;
  private worklet?: AudioWorkletNode;
  private audioSources: MediaStreamAudioSourceNode[] = [];
  private audioTrackIds = '';
  private elements = new Map<string, HTMLVideoElement>();
  private canvas = document.createElement('canvas');
  private timer?: ReturnType<typeof setInterval>;
  private origin = 0;
  private audioOrigin = 0;
  private wallOrigin = 0;
  private lastKeyframe = -Infinity;
  private stopped = false;
  private failure: Error | null = null;
  private snapshotting = false;
  private paused = false;
  private views: RecordingViews;

  constructor(views: RecordingViews, private onStats: (stats: RecorderStats) => void, private onError: (message: string) => void) {
    this.views = views;
    this.canvas.width = WIDTH; this.canvas.height = HEIGHT;
  }

  async start() {
    if (!window.isSecureContext || typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
      throw new Error('Recording needs a browser with WebCodecs audio and video support. Use current Chrome or Edge over HTTPS.');
    }
    const videoConfig: VideoEncoderConfig = { codec: 'vp8', width: WIDTH, height: HEIGHT, bitrate: 650_000, framerate: FPS, latencyMode: 'realtime' };
    const audioConfig: AudioEncoderConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 1, bitrate: 64_000 };
    const support = await Promise.all([VideoEncoder.isConfigSupported(videoConfig), AudioEncoder.isConfigSupported(audioConfig)]);
    if (support.some(result => !result.supported)) throw new Error('This browser cannot encode the evidence format. Use current Chrome or Edge.');
    if (this.stopped) return;
    this.videoEncoder = new VideoEncoder({
      output: (chunk, metadata) => { if (metadata?.decoderConfig) this.videoMeta = metadata; if (!this.stopped) this.video.add(EncodedPacket.fromEncodedChunk(chunk)); },
      error: error => this.fail(error),
    });
    this.audioEncoder = new AudioEncoder({
      output: (chunk, metadata) => { if (metadata?.decoderConfig) this.audioMeta = metadata; if (!this.stopped) this.audio.add(EncodedPacket.fromEncodedChunk(chunk)); },
      error: error => this.fail(error),
    });
    this.videoEncoder.configure(videoConfig); this.audioEncoder.configure(audioConfig);
    // Process the evidence mix without depending on a physical speaker.
    // Browsers without silent-sink support ignore the extra option.
    const audioOptions = { sampleRate: 48_000, sinkId: { type: 'none' as const } };
    this.context = new AudioContext(audioOptions);
    await this.context.audioWorklet.addModule('/recording-audio-worklet.js');
    if (this.stopped) return;
    await this.context.resume();
    if (this.context.state !== 'running') throw new Error('Allow audio playback to start evidence recording.');
    this.origin = performance.now(); this.wallOrigin = Date.now(); this.audioOrigin = this.context.currentTime;
    this.worklet = new AudioWorkletNode(this.context, 'holathere-recording-audio', { channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1] });
    this.worklet.port.onmessage = ({ data }: MessageEvent<{ samples: Float32Array<ArrayBuffer>; timestamp: number }>) => {
      this.worklet?.port.postMessage({ acknowledged: true });
      if (this.stopped || this.paused || this.failure || this.audioEncoder?.state !== 'configured') return;
      if (this.audioEncoder.encodeQueueSize > 10) { this.fail(new Error('Recording cannot keep up with this device.')); return; }
      const timestamp = Math.round((data.timestamp - this.audioOrigin) * 1_000_000);
      if (timestamp < 0) return;
      const sample = new AudioData({ format: 'f32-planar', sampleRate: 48_000, numberOfChannels: 1, numberOfFrames: data.samples.length, timestamp, data: data.samples });
      try { this.audioEncoder.encode(sample); } finally { sample.close(); }
    };
    // The worklet outputs silence; this keeps processing active without playing
    // the local microphone or duplicating the partner's existing audio player.
    this.worklet.connect(this.context.destination);
    this.update(this.views);
    this.timer = setInterval(() => this.frame(), 1000 / FPS);
    this.frame();
  }

  update(views: RecordingViews) {
    if (this.stopped) return;
    this.views = views;
    const tracks = [views.local, views.remote].flatMap(stream => stream?.getAudioTracks().filter(track => track.readyState === 'live') ?? []);
    const ids = tracks.map(track => track.id).join('|');
    if (ids !== this.audioTrackIds && this.context && this.worklet) {
      this.audioSources.forEach(source => source.disconnect()); this.audioSources = []; this.audioTrackIds = ids;
      for (const track of tracks) {
        const source = this.context.createMediaStreamSource(new MediaStream([track]));
        source.connect(this.worklet); this.audioSources.push(source);
      }
    }
    for (const [key, stream] of Object.entries({ local: views.local, remote: views.remote, localScreen: views.localScreen, remoteScreen: views.remoteScreen })) {
      let element = this.elements.get(key);
      if (!element) { element = document.createElement('video'); element.muted = true; element.playsInline = true; this.elements.set(key, element); }
      if (element.srcObject !== stream) { element.srcObject = stream; if (stream) void element.play().catch(() => {}); }
    }
  }

  private frame() {
    if (this.stopped || this.paused || this.failure || this.videoEncoder?.state !== 'configured') return;
    const at = (performance.now() - this.origin) / 1000;
    this.video.prune(at); this.audio.prune(at);
    const paint = this.canvas.getContext('2d', { alpha: false })!;
    paint.fillStyle = '#10232a'; paint.fillRect(0, 0, WIDTH, HEIGHT);
    const draw = (key: string, name: string, x: number, y: number, width: number, height: number) => {
      const element = this.elements.get(key);
      const stream = element?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks()[0];
      const enabled = key === 'local' ? this.views.localVideoEnabled !== false : key === 'remote' ? this.views.remoteVideoEnabled !== false : true;
      if (enabled && element && element.readyState >= 2 && element.videoWidth && track?.enabled && track.readyState === 'live') {
        const scale = Math.min(width / element.videoWidth, (height - 26) / element.videoHeight);
        const w = element.videoWidth * scale, h = element.videoHeight * scale;
        paint.drawImage(element, x + (width - w) / 2, y + (height - 26 - h) / 2, w, h);
      } else { paint.fillStyle = '#d2dfdd'; paint.font = '18px sans-serif'; paint.fillText('Camera off / unavailable', x + 15, y + height / 2, width - 30); }
      paint.fillStyle = '#10232a'; paint.fillRect(x, y + height - 26, width, 26);
      paint.fillStyle = '#ffffff'; paint.font = '16px sans-serif'; paint.fillText(name, x + 10, y + height - 7, width - 20);
    };
    // A negotiated receive transceiver has a live track even before anyone
    // shares. Use the same sharing state as the call view, not track existence.
    const sharing = this.views.remoteSharing && this.views.remoteScreen?.getVideoTracks().some(track => track.readyState === 'live') ? 'remoteScreen' : this.views.localSharing && this.views.localScreen?.getVideoTracks().some(track => track.readyState === 'live') ? 'localScreen' : null;
    if (sharing) {
      draw(sharing, 'Shared screen', 0, 0, 704, HEIGHT);
      draw('remote', this.views.remoteName, 704, 0, 256, HEIGHT / 2);
      draw('local', this.views.localName, 704, HEIGHT / 2, 256, HEIGHT / 2);
    } else {
      draw('remote', this.views.remoteName, 0, 0, WIDTH / 2, HEIGHT);
      draw('local', this.views.localName, WIDTH / 2, 0, WIDTH / 2, HEIGHT);
    }
    if (this.videoEncoder.encodeQueueSize <= 3) {
      const frame = new VideoFrame(this.canvas, { timestamp: Math.round(at * 1_000_000), duration: Math.round(1_000_000 / FPS) });
      const keyFrame = at - this.lastKeyframe >= 1;
      try { this.videoEncoder.encode(frame, { keyFrame }); if (keyFrame) this.lastKeyframe = at; } catch (error) { this.fail(error); } finally { frame.close(); }
    }
    if (Math.floor(at * FPS) % FPS === 0) this.onStats({ seconds: Math.min(BUFFER_SECONDS, at), bytes: this.video.byteLength + this.audio.byteLength });
  }

  async capture(): Promise<RecordingClip> {
    if (this.stopped || this.failure || !this.videoEncoder || !this.audioEncoder) throw this.failure ?? new Error('Recording is not ready.');
    if (this.snapshotting || this.paused) throw new Error('A report recording is already being prepared.');
    this.snapshotting = true;
    const end = (performance.now() - this.origin) / 1000;
    // Freeze at the Report click. The live call keeps running, but neither
    // encoder accepts media while the report dialog is open.
    this.paused = true;
    clearInterval(this.timer);
    void this.context?.suspend().catch(() => {});
    const capturedAt = new Date(this.wallOrigin + end * 1000).toISOString();
    try {
      await Promise.all([this.videoEncoder.flush(), this.audioEncoder.flush()]);
      this.lastKeyframe = -Infinity;
      const video = this.video.between(Math.max(0, end - BUFFER_SECONDS), end);
      const firstKey = video.findIndex(packet => packet.type === 'key');
      if (firstKey < 0) throw new Error('A video frame is not ready yet. Try again in a moment.');
      const frames = video.slice(firstKey);
      const start = frames[0].timestamp;
      const last = frames.at(-1)!;
      const until = Math.min(end, last.timestamp + last.duration);
      const audio = this.audio.between(start, until);
      if (!audio.length) throw new Error('Audio recording is not ready. Try again in a moment.');
      const target = new BufferTarget();
      const output = new Output({ format: new WebMOutputFormat(), target });
      const videoSource = new EncodedVideoPacketSource('vp8');
      const audioSource = new EncodedAudioPacketSource('opus');
      output.addVideoTrack(videoSource, { frameRate: FPS }); output.addAudioTrack(audioSource);
      await output.start();
      // Interleave packets to avoid a second unbounded muxer queue. Rebase a
      // decodable keyframe to zero; at most one second is lost at the boundary.
      const packets = [...frames.map(packet => ({ packet, video: true })), ...audio.map(packet => ({ packet, video: false }))].sort((a, b) => a.packet.timestamp - b.packet.timestamp);
      let firstVideo = true, firstAudio = true;
      for (const { packet, video } of packets) {
        const shifted = packet.clone({ timestamp: packet.timestamp - start });
        if (video) { await videoSource.add(shifted, firstVideo ? this.videoMeta : undefined); firstVideo = false; }
        else { await audioSource.add(shifted, firstAudio ? this.audioMeta : undefined); firstAudio = false; }
      }
      videoSource.close(); audioSource.close(); await output.finalize();
      if (!target.buffer) throw new Error('Could not finalize the recording.');
      return { blob: new Blob([target.buffer], { type: 'video/webm' }), duration: until - start, capturedAt, startedAt: new Date(this.wallOrigin + start * 1000).toISOString() };
    } finally { this.snapshotting = false; }
  }

  private fail(error: unknown) {
    if (this.failure || this.stopped) return;
    this.failure = error instanceof Error ? error : new Error('Recording failed.');
    this.onError('Evidence recording stopped. The call can continue. ' + this.failure.message);
    this.stop();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true; clearInterval(this.timer);
    this.audioSources.forEach(source => source.disconnect()); this.audioSources = [];
    if (this.worklet) { this.worklet.port.onmessage = null; this.worklet.disconnect(); }
    void this.context?.close().catch(() => {});
    if (this.videoEncoder?.state !== 'closed') this.videoEncoder?.close();
    if (this.audioEncoder?.state !== 'closed') this.audioEncoder?.close();
    this.elements.forEach(element => { element.pause(); element.srcObject = null; }); this.elements.clear();
    this.video.clear(); this.audio.clear(); this.canvas.width = 0; this.canvas.height = 0;
  }
}
