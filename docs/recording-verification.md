# Recording verification — 2026-11-17

Local branch: `codex/video-recording-buffer`, based on main `3525acba81fca869fe7cd855ff2ec0c7d56b16f9`. Verification did not deploy or restart the existing cloud application. Post-call reporting and buffer handoff are deferred from this feature scope. The dedicated recording bucket was created under the user's explicit authorization; see `aws-deployment/recording-bucket.json`.

## Results

| Check | Observed result |
| --- | --- |
| Backend regression and recording tests | 122 passed, 0 failed, including 13 new recording/window cases |
| Backend coverage | Built-in Node coverage completed; loaded backend source: 91.00% lines, 87.27% branches, 94.91% functions; `coverage/server.lcov` generated |
| Browser feature suite | 3 passed in real Chromium contexts using synthetic media |
| Mid-call capture | Standalone WebM created before hang-up; a second capture worked while the call continued |
| Both participants | Recorded blue/red synthetic camera images checked against their expected layout and absolute color levels |
| Both voices | Independent 440 Hz and 660 Hz participant tones were present in decoded audio, confirmed by spectral analysis |
| Shared screen and both cameras | All three views were visible in recorded pixels; shared-screen color was present in all 60 one-second samples across the final clip |
| Real rolling window | After more than 65 seconds, the extracted clip was 59.6 seconds, 1,913,017 bytes, VP8/Opus, 960×540, 15 fps |
| Unsupported recording APIs | Clear limitation message; Report disabled; microphone control and live call remained usable |
| S3 upload and metadata | Actual local browser → API → private S3 + local PostgreSQL round trip completed |
| Admin access | Existing admin role obtained a temporary URL; the returned private S3 file loaded and decoded in an actual browser |
| Access refusal | Unauthenticated API access returned 401; learner media access and unsigned S3 requests returned 403 |
| Expiry and cleanup | Unit tests refused expired playback, capped near-expiry URLs, and removed the newly uploaded object when metadata persistence failed |
| Lifecycle configuration | Actual bucket has enabled seven-day expiration, all four public-access blocks, encryption, HTTPS-only policy, and disabled versioning |
| TypeScript / React lint | Server and client TypeScript checks and lint of changed recording components/hooks passed |
| Production build | Completed successfully; no deployment performed |

Coverage describes modules loaded by the backend test suite, not whole-project or frontend coverage. Unit tests mock database/storage; the separate browser/S3 check above exercised their real integrations. S3 physical deletion was **not** observed seven days later; its configured rule and object expiration header were verified, while API expiry was exercised using a controlled test clock.

## Local handoff

The development app is left at `https://localhost:3000` with API port 4000. Runtime PID and logs are under gitignored `.local-https/`. Use current desktop Chrome or Edge, accept the local HTTPS certificate, and allow the microphone/camera. Connect two different learner accounts with complementary languages, then press **Report** in the call header. Its minimal confirmation dialog warns about the pre-click recording and provides **Report user**, without preview/download controls. Successful evidence saving displays a toast. Recording pauses until the dialog closes, then starts a fresh buffer. The backend still saves evidence only, without filing a misconduct report or invoking moderation.

Setup and integration instructions are in [recording-buffer.md](recording-buffer.md). Synthetic artifacts are retained locally under gitignored `coverage/recording-verification/`:

- `report-confirmation.png`: current minimal report confirmation dialog.
- `report-toast.png`: current success toast after saving evidence.
- `screen.webm`: final rolling-minute clip.
- `both-participants.webm`: short mid-call clip.

Run `npm run test:server` or `npm run test:coverage` without AWS credentials. Browser tests require the local app and PostgreSQL; the recording browser suite also works without AWS by default. Set `RECORDING_E2E_S3=1` to opt into its actual upload check.

## Limits and existing follow-up

- Desktop Chromium was verified. Physical mobile devices, Safari and Firefox were not claimed as tested; recording requires WebCodecs video/audio encoding. Unsupported encoders leave the call usable.
- Keyframe alignment produces approximately 59–60 seconds for a full buffer, with up to one second less at the start. Short calls return available footage.
- Client recordings can be affected by browser suspension or device performance and are not tamper-proof server recordings. The byte cap and audio-worklet message credits bound queued recording data.
- Real production retention stays gated on a persisted-report authorizer that the reporting feature must supply. Transcription, real reporting workflows, and admin screens remain separate features.
- The existing Next.js 16.4.2 installation displays a security upgrade advisory. Its advisory gate required a build retry; the retry completed. The framework version was not changed as part of the recording feature.

## Report dialog follow-up

The revised header button and minimal confirmation dialog passed all three recording browser tests. The first test used the real dedicated S3 bucket and local PostgreSQL; the other tests used intercepted evidence-upload responses. The tests confirmed:

- No preview, download, or S3 controls appear in the dialog; it contains the pre-click recording disclosure and **Report user** action.
- Both encoders remain paused throughout a 30-second dialog wait, while the other participant continues recording.
- A failed upload shows an error without a success toast. Retrying sends the identical bytes and click-time timestamp.
- A successful actual S3 upload closes the dialog and shows **Report evidence saved.** Learner playback access remains forbidden.
- Submission and cancellation resume a fresh rolling buffer. A subsequent short capture excludes the earlier recording and the report-dialog wait.
- The final rolling minute retains the shared screen and both camera views. Unsupported encoders leave the call controls usable.

The recorder uses a silent audio sink where supported so its internal mixing does not rely on a physical speaker. Browser fixtures wait for remote video readiness before checking the final pre-click frame. Some diagnostic runs encountered a call disconnection or a Playwright response-metadata hang after a successful upload. The optional storage helper now completes the real API exchange with `route.fetch()`, retains its actual metadata and fulfills that exact response to the browser, avoiding a later read through Chromium's response-body protocol after clip decoding. Bounded test steps keep failures localized. The final normal browser run passed.

Client TypeScript and lint of the four changed TypeScript/React files passed. The production build also passed. A separate full client lint run still reports eight existing errors and two warnings in unrelated pages/components (certificate review, home/signup navigation, PartnerCard, CertificateUpload and ProfileForm); those files were not changed.

Updated local screenshots are `coverage/recording-verification/report-confirmation.png` and `report-toast.png`. The app is left running with the client development server and a stable, unwatched local API process; runtime details remain in `.local-https/runtime.json`.

## Recording metadata cleanup

Removed the redundant `media_type` field from the recording schema, service record and PostgreSQL repository. Migration `009_recording_clips_remove_media_type.sql` upgrades existing installations; the initial recording-table definition also omits the field. WebM request validation and S3 content/playback headers remain enforced.

Verified the migration against the local PostgreSQL database: all 15 existing recording rows were preserved, the table has 11 columns, repeated migration is safe, and an actual repository INSERT/find round trip passed inside a rolled-back savepoint. No test row or S3 object was added. Server TypeScript and all 122 backend tests passed. The local API was restarted with the updated code.
