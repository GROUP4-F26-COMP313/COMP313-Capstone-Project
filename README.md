# HolaThere

HolaThere is a prototype for a live two-person language practice conversation. This repository is an npm workspace: the Next.js client is `apps/client`, and the API is `apps/server`.

## Prerequisites

- Node.js and npm. The package files do not set an `engines` field. Use a current Node.js and npm.
- PostgreSQL is part of the local setup. [Setting up PostgreSQL](docs/postgresql-setup.md) walks through the download, a default install, starting the server, and creating the `holathere` database and its tables in pgAdmin.
- The secret values for the root `.env`. Contact the project owner for those values.

## Install

From the repository root, after cloning:

```bash
npm install
npx playwright install
```

`npm install` installs the workspace packages, including `@playwright/test`. `npx playwright install` downloads the browsers Playwright drives.

## Environment

Copy `.env.example` to `.env` in the repository root and fill in the values. `.env` is gitignored. That file is the only env file. The server loads it with `node --env-file=../../.env`. The Next.js client loads the same file when it starts, and again from `apps/client/next.config.ts`, so a value in the root file replaces one from anywhere else.

The server starts only when these are set:

- `GOOGLE_CLIENT_ID`
- `SESSION_SECRET`
- `DATABASE_URL`

`.env.example` also names `PORT`, `API_URL`, and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. With `PORT` unset, the server listens on port 4000. The sign-in page shows the Google button when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set. The Next rewrite uses `API_URL` and defaults to `http://127.0.0.1:4000`.

Optional values in the same file:

- `REPUTATION_TEST_DATABASE_URL` — a separate local database for the reputation PostgreSQL tests. Leave it empty to skip that test.
- `RECORDING_S3_BUCKET`, `RECORDING_AWS_REGION`, and `RECORDING_ALLOW_DEV_UPLOADS` — evidence storage for a confirmed report clip. The in-call buffer works without them. See [recording setup](docs/recording-buffer.md).
- `TURBOSCRIBE_API_URL` and `TURBOSCRIBE_API_KEY` — transcription of a retained report clip. If either is unset, the transcript stays pending.

Do not add `apps/client/.env` or `apps/client/.env.local`. Next.js would still read a key from those files when the root `.env` does not define that key. Restart `npm run dev` after changing `.env`. Ask the project owner for the secret values.

## Database

Create the PostgreSQL database and set `DATABASE_URL` in the root `.env`. Then apply the schema. For local initiation, seed the Playwright learner accounts after migrate:

```bash
npm run migrate
npm run seed
```

`npm run migrate` runs the server migrate script. It applies the files named in `apps/server/src/db/migrate.ts`, in this order: `001_init.sql`, `002_accounts.sql`, `003_user_role.sql`, `004_certificate_submissions.sql`, `005_call_sessions.sql`, `006_guidelines.sql`, `007_certificate_review_reason.sql`, `008_recording_clips.sql`, `009_recording_clips_remove_media_type.sql`, `010_reviews.sql`, `011_misconduct_reports.sql`, `012_friendships.sql`, `013_report_decisions.sql`, `014_conversations.sql`, `015_report_prior_state.sql`, `016_report_outcome_notices.sql`, `017_review_reason.sql`, `018_blocks.sql`, `019_call_kind_rerequest.sql`, `020_reputation_matchmaking.sql`, and `021_reputation_details.sql`. When an older `users` table already exists and has no `email` column, the script skips `001_init.sql` and still applies the later files. Migrate stays schema-only and does not insert accounts. `NUKE.sql` is not part of migrate.

`npm run seed` applies only `apps/server/sql/seed_demo_accounts.sql`. It is for local initiation. Running it again does not duplicate users. The password for every seeded account is `Sup3r-Secret!`, the same password the Playwright happy-path logins use. Display name is the username. Sign in with the email or the username. Google sign-in does not open the admin account.

Learners:

- `ada.signup@example.com` / `AdaSignup` — learner
- `ada.email@example.com` / `AdaByEmail` — learner
- `ada.username@example.com` / `AdaByName` — learner
- `ada.admin@example.com` / `AdaAdmin` — admin. Sign in with the email or the username and `Sup3r-Secret!`.

New profiles, including these seeded ones, start at reputation weight 75. The app shows `Math.round(weight / 10) / 2`, so 75 appears as 4.0. The raw weight is not shown.

## Run

```bash
npm run dev
```

`npm run dev` starts both workspaces on Windows, macOS, or Linux. Next.js serves the client directly at https://localhost:3000 and prints the HTTPS addresses available on your local network. The API stays at http://127.0.0.1:4000. The browser reaches it through the same-origin Next rewrite.

The project's `scripts/dev-client.mjs` prepares the development certificates using the JavaScript `mkcert` npm dependency, then starts Next.js with its built-in HTTPS support. No separate proxy, external certificate program, or demo folder is needed. Certificates and private keys stay in the gitignored `.local-https` directory.

For local testing, open the printed HTTPS address and accept the browser certificate warning: **Advanced / Show Details > Proceed / Visit Website**. Then allow camera and microphone access when prompted. Chrome has been verified with this click-through flow; browser policies and warning labels can vary.

`npm run dev:server` and `npm run dev:client` start one workspace each. HTTPS preparation runs only for development. Production build/start commands keep the deployed HTTPS proxy setup.

## Tests

### Playwright

Playwright does not start the app. Run `npm run dev` first. Tests open https://localhost:3000 and automatically accept the local development certificate. Set PLAYWRIGHT_BASE_URL to test another address; explicit remote URLs validate TLS unless PLAYWRIGHT_IGNORE_HTTPS_ERRORS=1 is set. `npm test` and `npm run test:e2e` both run that Playwright suite.

A rejection test attempts the successful action and fails when the product blocks it. That red result is the failure on purpose. A passing test is only one whose success state is visible, including the duplicate-account alert.

To test the whole suite:

```bash
npm run test:e2e
```

`npx playwright test` is the same run.

To test one specific file:

```bash
npx playwright test e2e/signup.spec.ts
```

Some other files, for example, are `e2e/signup-password.spec.ts`, `e2e/login.spec.ts`, `e2e/login-injection.spec.ts`, `e2e/session.spec.ts`, and `e2e/profile.spec.ts`.

To run one test by title:

```bash
npx playwright test -g "login by email"
```

The sign-up test "a new email and username open the profile" creates a new user when it passes.

### Server tests

`apps/server/test/` is a separate Node test-runner suite. `npm test` runs Playwright. Run these from the repository root. `tsx` is the dependency already installed for `@holathere/server` (hoisted to the root `node_modules`). These tests do not need `npm run dev`.

All of them:

```bash
node --import tsx --test "apps/server/test/*.test.ts"
```

One file:

```bash
node --import tsx --test apps/server/test/accountRules.test.ts
```

The suite is every `apps/server/test/*.test.ts` file. `npm run test:server` and `npm test -w @holathere/server` run that same suite. `npm run test:coverage` writes a coverage summary and `coverage/server.lcov`. Set `REPUTATION_TEST_DATABASE_URL` when you want the optional PostgreSQL reputation tests included.

## Local dashboard

With dependencies installed, the database migrated, and the root .env configured, run `npm run dev` from the repository root. Open https://localhost:3000 and sign in. A learner who has not accepted the current guidelines is sent to `/guidelines` before the rest of the workspace. After that, the app opens `/dashboard`.

The sidebar links to Overview, Conversations, Friends (`/friends`), Messages (`/messages`), and Language stats. The account menu has **Edit profile** (`/profile`), **Conduct history** (`/profile/misconducts`), and **Log out**. An admin session is sent to `/admin` (certificates and misconduct reports) instead of the learner dashboard.

The dashboard reads the current account from `/api/profile`, including the displayed reputation score. The practice checkboxes contain the account's saved target languages, initially all checked. Choose one or more for each queue attempt. With no saved targets, the selector shows N/A and links to the profile editor.

Speaking time and the per-language time bars show N/A. Those totals are not stored yet. Recent conversations and `/history` load saved call sessions from `GET /sessions`. Ended calls are recorded for both participants, including attempts that did not connect, and the dashboard refreshes after the record is saved. The three icebreaker prompts are static text in the dashboard, not a stored catalog.

## Waiting queue

**Join queue** searches using the checked saved target languages. **Leave queue** cancels waiting. The timer uses the server's join timestamp. Two people match only when each offers a language the other checked for this attempt. Offered languages are the native language and every proficient language, verified or not. Compatibility never becomes a one-way match.

Reputation splits waiters into pools: good (weight 80–100), neutral (65–79), and bad (0–64). Same-pool pairs are reserved first, and the oldest compatible pair in that stage wins. After both people have waited 30 seconds, a neutral user may match a good user, then a bad user. Good and bad never match. A block in either direction keeps the pair out of every stage. The rules are in [reputation and matchmaking](docs/reputation-matchmaking.md) and [mutual matchmaking](specs/matchmaking.md).

The partner card appears with no accept or decline step, then the direct peer call opens: microphone, camera, mute, hang-up, and desktop screen share. There is no TURN relay. **Leave match** ends the pair for both users. Call behavior is in [the peer-call note](specs/peer-call.md).

- One active entry per account. The tab that joins owns that entry; another tab can view the status but cannot cancel it.
- Refreshing, closing, or leaving the dashboard removes that tab's queue entry or ends its active match once its socket disconnect is detected. An unrelated tab disconnect does not cancel it.
- Reconnection synchronizes the current status without automatically joining again. A backend restart empties the queue. Scores and profiles stay in PostgreSQL.
- Joining requires a connected socket, a username, a native language, one or more saved target languages, and no active suspension. A reputation warning (`warning_gate_open`) returns 403 `GUIDELINES_REQUIRED`. The current guidelines version is the constant `CURRENT_GUIDELINES_VERSION` in `apps/server/src/utils/guidelines.ts` (currently 1). `POST /guidelines/accept` records that version. There is no in-app editor for the guidelines text.
- Queue entries and active matches stay in memory in the one API process. There is no queue table and no Redis.

HTTP: `GET /queue` reads idle, waiting, or matched state; `POST /queue` joins with `{ "target_languages": ["fr", "es"], "connection_id": "socket-id" }`; `DELETE /queue` leaves waiting; `DELETE /match` ends a match. Both deletes use `{ "connection_id": "socket-id" }`. The browser uses the existing `/api` proxy. Socket.IO at `/socket.io` (browser path `/api/socket.io`) sends private `queue.state` updates and `match.ready` to the two owning sockets. A match payload includes the displayed reputation, not the raw weight.

## Automatic deployment

GitHub Actions validates PRs and updates the existing Lightsail app after a push or merge to `main`. It preserves the server environment and database, takes a database backup, and restores the previous app if local health checks fail. The repository secret `HOLATHERE_DEPLOY_SSH_KEY` must be configured before deployment is enabled. See [automatic deployment setup and recovery](docs/automatic-deployment.md).

## AI assistants

[docs/ai-agent-guide.md](docs/ai-agent-guide.md) is how to use Copilot or Claude on this repository. While `specs/specs.md` says Draft, that guide stays on questions.

## Local network testing

1. Run `npm run dev` on the computer hosting the app. Next.js serves HTTPS on port 3000 and the terminal prints its current LAN addresses.
2. Connect the other device to the same Wi-Fi and open `https://<this-computer-LAN-IP>:3000`.
3. Accept the browser's local certificate warning: **Advanced / Show Details > Proceed / Visit Website**.
4. Allow camera and microphone access, and sign in with two different accounts. Save complementary spoken and target languages, then join the queue on both devices.

Chrome has been tested using the browser's normal warning and Proceed button, with camera and microphone access enabled afterward. Other devices and browser versions still need their own call check.

The computer's firewall must allow incoming connections to port 3000, and the Wi-Fi must allow devices to communicate with each other. Other devices use the same-origin /api proxy and do not need to connect to port 4000.

Development certificates are generated automatically and reused across restarts. If this computer's IP changes, restart `npm run dev` to update the certificate for the new address. The deployed app uses its existing public HTTPS certificate.

Run `npm run test:dev` to check certificate generation, reuse, IP changes, and the production startup guard.

## Rolling recording buffer

The local recording feature keeps a compressed rolling minute of both cameras, both voices, and the shared screen when present. In current desktop Chrome/Edge, **Report** in the call header freezes the preceding minute and pauses recording while its confirmation dialog is open. The dialog has a recording disclosure and **Report user** button; successful saving shows a toast. Closing it starts a fresh buffer. Evidence saving requires the recording settings in the root `.env`; the UI exposes no preview/download or storage details. This control saves evidence only; the report and admin workflows remain separate.

See [recording setup, API contracts, limits, and integration boundaries](docs/recording-buffer.md) and [verification results](docs/recording-verification.md). The optional S3 bucket uses seven-day lifecycle expiration; playback access is also checked against expiry by the API.

`npm run test:server` runs the backend suite. `npm run test:coverage` generates its coverage summary and `coverage/server.lcov` using Node's built-in coverage support. The real two-browser recording checks are `npx playwright test e2e/recording.spec.ts --workers=1`, with the development app already running.

The root `PORT` setting belongs to the API. The HTTPS development client stays on port 3000, including after Next.js configuration reloads.
