# Rolling call recording

Feature #208 / #261; FR-010. Implements the in-call recording buffer and evidence transport, including both participants, the shared screen, private S3 storage and seven-day retention. Post-call buffer handoff, real report creation, moderation, transcription, reputation changes and admin screens remain separate work.

## Try it locally

1. Install workspace dependencies with `npm install`. For browser tests, install Chromium with `npx playwright install chromium`.
2. Configure the existing root `.env` and local PostgreSQL as described in the root README. Run `npm run migrate` to apply the recording migrations (`008` and `009`); do not reset the database. Migration `009` removes the redundant `media_type` column from existing recording tables while preserving their rows.
3. Run `npm run dev`. Open `https://localhost:3000` in current Chrome or Edge, accept the local certificate, and allow microphone/camera access.
4. Sign in as different learners in two browser profiles or devices. Save complementary spoken/target languages, accept guidelines, and join the queue on both.
5. During the call, press **Report** in the top header. This freezes the preceding minute immediately and pauses recording. The dialog contains a short recording disclosure and **Report user** confirmation, with no preview, download, or storage controls. Confirming saves the evidence and displays a success toast. Cancel, close, or successful submission closes the dialog and starts a fresh rolling buffer.

The current backend saves evidence only; the real misconduct report, reputation changes and moderation remain separate features. The success toast says **Report evidence saved.** The header control is absent from production builds. `RollingCallRecorder.capture()` pauses encoding and captures the click-time window. `useCallRecording.resume()` starts a new recorder after the dialog closes, so later clips contain no report-dialog footage or stitched pre-pause history.

## Recording and memory

Each browser encodes the video/audio it receives plus its own camera and microphone. A canvas fits the full pictures without cropping. During screen sharing, the selected shared screen occupies the main area and both cameras remain visible alongside it. Remote sharing takes priority when both users share, matching the current call view. Only media available to the capturing browser can appear in its clip.

Native WebCodecs encodes a 960×540 canvas at 15 fps, targeting 650 kbps VP8 video and 64 kbps mono Opus audio. A Web Audio worklet mixes both voices without playing the local microphone or duplicating partner playback. Where supported, its silent audio sink keeps that processing independent of physical speaker changes. Muted microphones stay silent; disabled cameras use a placeholder. Camera/microphone replacement reconnects the recording inputs without changing the live call.

Only encoded packets from the latest 60 seconds remain in memory. Each track also has a 12 MiB defensive cap. Raw video frames and PCM audio blocks are released after encoding. One snapshot can temporarily retain another window while it is muxed; repeated captures are serialized. Total browser memory includes decoders, canvas surfaces, and encoder resources as well as encoded data.

Snapshots are anchored synchronously to the Report button press, not dialog rendering or upload completion. Video frame submission and audio encoding stop while the dialog is open; the recording audio context is suspended, while the live call continues. Waiting or retrying a failed upload never recaptures or changes the selected clip. Closing the dialog discards the old rolling window and resumes with fresh encoder clocks and buffers. An available video keyframe at or after the cutoff begins the clip, so a full buffer yields approximately **59–60 seconds** (up to one keyframe interval less than a minute), never an arbitrary undecodable tail of a MediaRecorder file. Short calls return their available media. Mediabunny muxes VP8/Opus packets into a standalone WebM without reencoding the whole call. The proposed bitrate implies roughly 5.4 MB/minute, but actual files depend on scene complexity and browser behavior.

Current Chrome/Edge with WebCodecs audio/video encoding and HTTPS are supported. Feature detection reports unsupported encoders without breaking the call. Safari/Firefox and mobile background/screen-lock behavior are not claimed as verified. Browsers can suspend capture in the background. This client-generated recording is the participant's perspective, not tamper-proof server evidence.

Hang-up, navigation, logout, and component disposal stop encoding, disconnect the recording audio graph, release preview elements, and discard the buffer. Post-call buffer ownership and handoff are explicitly deferred. This also means a partner ending the call while the report dialog is open can interrupt submission; the current development action requires an active match.

## S3 and local development

Local buffering needs no AWS credentials. The confirmation dialog requires configured evidence storage to submit; it does not expose media viewing or download to the learner. Optional uploads use the Node server's standard AWS credential chain. Put these settings in the **root** `.env` only:

```dotenv
RECORDING_S3_BUCKET=<dedicated-recordings-bucket>
RECORDING_AWS_REGION=us-east-1
RECORDING_ALLOW_DEV_UPLOADS=true
```

Use a developer AWS profile scoped to the dedicated bucket when sharing this workflow with teammates; credentials are never committed or sent to the browser. The laptop's existing profile is unchanged. The owned bucket's exact name, account, tags and configuration are recorded in `docs/aws-deployment/recording-bucket.json`. No existing Lightsail application or unrelated AWS resource is reconfigured.

Objects use `development/<sessionId>/<clipId>.webm` or `report/<sessionId>/<clipId>.webm`. Public access is blocked; bucket-owner-enforced ownership, SSE-S3 encryption, HTTPS-only access, and a seven-day S3 Lifecycle expiration rule are configured. Versioning is disabled so expiration removes the actual object. S3 processes expiration asynchronously. The API independently refuses playback access at `expires_at`, and caps signed URL lifetime to the remaining retention time. Metadata remains for report/history integration; no cleanup worker is needed for video deletion.

The local opt-in allows the **Report user** confirmation to save synthetic/development evidence without building the report feature. It is ignored when `NODE_ENV=production`. Production uploads require a persisted report verified by an injected server-side `authorizeReport` implementation. Until that is supplied, report uploads fail closed, including when a browser supplies a plausible report UUID.

## API contract and ownership

| Operation | Authorization | Result |
| --- | --- | --- |
| `GET /matches/:matchId/recording-context` | Session and current match participation | Durable call-session UUID; local development-upload availability |
| `POST /calls/:sessionId/recordings?purpose=development` | Session, call participation, explicit non-production opt-in | Stores one validated clip and returns ID, duration, bytes, expiry |
| `POST /calls/:sessionId/recordings?purpose=report&report_id=...` | Session, call participation, injected persisted-report authorization | Same evidence transport, linked to the authorized report |
| `GET /recordings/:id/playback[?download=1]` | Existing session **and admin role** | Short-lived inline/download URL, maximum five minutes and no later than expiry |

The upload request body is binary `video/webm`, with `X-Recording-Captured-At` in ISO format. The server parses the actual file, checks both audio/video tracks, VP8/Opus codecs, duration ≤60.25 seconds (container timing tolerance), dimensions ≤1280×720, timestamp plausibility and size ≤12 MiB. Client duration/size claims are not trusted. Metadata goes through the repository layer into `recording_clips`; media bytes go only to private S3. The table does not store a media-type column because every recording is WebM; upload validation and S3 playback headers still enforce `video/webm`. A failed database insert cleans up only the object just uploaded.

The reporting team owns `/calls/:sessionId/report`, real report records, deduplication and reputation consequences. Its future authorizer must verify reporter, subject and call against that stored report before calling this transport. `report_id` is an opaque optional UUID here because the report table does not yet exist; add the appropriate foreign key when that feature lands. The admin team owns report listing/player screens and may call the existing authorized media-access operation. There is no new report list, moderation panel, or transcription integration.

## Tests and coverage

- `npm run test:server`: existing Node test-runner suite plus recording authorization, actual WebM parsing, expiry, storage failure cleanup, and packet-window tests. Uses in-memory repositories/storage.
- `npm run test:coverage`: same suite with Node's built-in experimental V8 coverage, console summary and `coverage/server.lcov` (gitignored). No coverage dependency is required. The report covers loaded backend source modules, not the frontend, unloaded entry points, or real database/S3 execution.
- `npx playwright test e2e/recording.spec.ts --workers=1`: two actual browser contexts with synthetic cameras/audio, a 30-second report-dialog pause, unchanged retry payload, success toast, cancellation, fresh-buffer resumption, unsupported-browser handling, and a real elapsed minute of screen sharing. The tests decode intercepted upload bytes directly; the product UI exposes no recording preview/download. These tests need no AWS credentials. Set `RECORDING_E2E_S3=1` in the test process to additionally exercise the upload; that requires the local opt-in/storage configuration above. Tests create new local learner accounts, and the optional uploaded development clip expires after seven days.
- Existing `npm test` / `npm run test:e2e`: Playwright UI suites. Some older rejection tests deliberately expect failures, as documented in the original README; they are not a clean pass/fail regression gate.

The server must already be running for browser tests. Test artifacts go into gitignored `test-results/`. The tiny `apps/server/test/fixtures/recording.webm` file is generated synthetic color/tone footage, with no user media.
