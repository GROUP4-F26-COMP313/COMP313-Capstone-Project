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

Do not add `apps/client/.env` or `apps/client/.env.local`. Next.js would still read a key from those files when the root `.env` does not define that key. Restart `npm run dev` after changing `.env`. Ask the project owner for the secret values.

## Database

Create the PostgreSQL database and set `DATABASE_URL` in the root `.env`. Then apply the schema. For local initiation, seed the Playwright learner accounts after migrate:

```bash
npm run migrate
npm run seed
```

`npm run migrate` runs the server migrate script. It applies `apps/server/sql` in order: `001_init.sql`, `002_accounts.sql`, `003_user_role.sql`, `004_certificate_submissions.sql`, and `005_call_sessions.sql`. When an older `users` table already exists and has no `email` column, the script skips `001_init.sql` and still applies the later files. Migrate stays schema-only and does not insert these accounts.

`npm run seed` applies only `apps/server/sql/seed_demo_accounts.sql`. It is for local initiation. Running it again does not duplicate users. The password for every seeded account is `Sup3r-Secret!`, the same password the Playwright happy-path logins use. Display name is the username. Sign in with the email or the username. Google sign-in does not open the admin account.

Learners:

- `ada.signup@example.com` / `AdaSignup` — learner
- `ada.email@example.com` / `AdaByEmail` — learner
- `ada.username@example.com` / `AdaByName` — learner
- `ada.admin@example.com` / `AdaAdmin` — admin. Sign in with the email or the username and `Sup3r-Secret!`.

Admin:

- Email: `admin@example.com`
- Username: `Admin`
- Password: `Sup3r-Secret!`

## Run

```bash
npm run dev
```

`npm run dev` starts both workspaces. The client is http://127.0.0.1:3000. The API is http://127.0.0.1:4000. The browser talks to the API through the Next rewrite (`/api/*` on port 3000), not by calling port 4000 itself.

The root `dev` script starts the server, then uses PowerShell to wait three seconds before the client. `npm run dev:server` and `npm run dev:client` start one workspace each.

## Tests

### Playwright

Playwright does not start the app. Run `npm run dev` first. Tests open http://127.0.0.1:3000. `npm test` and `npm run test:e2e` both run that Playwright suite.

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

To performe one test by title:

```bash
npx playwright test -g "login by email"
```

### Accounts the browser tests expect

The project owner provides or seeds these accounts. Happy-path logins use the password `Sup3r-Secret!` from `e2e/support.ts`.

- `ada.signup@example.com` / `AdaSignup` — duplicate sign-up
- `ada.email@example.com` / `AdaByEmail` — duplicate email, and login by email
- username `AdaByName`, login identifier `adabyname` — duplicate username, and login by username
- `ada.admin@example.com` / `AdaAdmin` / `Sup3r-Secret!` — local admin seed. The browser tests do not sign in as this account.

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

The test files are `accountRules.test.ts`, `adminGoogle.test.ts`, `profile.test.ts`, and `sessionBinding.test.ts`.

## Local dashboard

With dependencies installed, the database migrated, and local environment files configured, run `npm run dev` from the repository root. Open http://127.0.0.1:3000 and sign in to reach `/dashboard`. Click your name in the top right for **Edit profile** and **Log out**. Edit profile opens the original editor at `/profile`.

The dashboard reads the current account from `/api/profile`. The practice checkboxes contain the account's saved target languages, initially all checked. Choose one or more for each queue attempt. With no saved targets, the selector shows N/A and links to the profile editor.

Speaking time and language statistics show N/A because those records are not available yet. Recent conversations and /history use saved call sessions. Ended calls are recorded for both participants, including attempts that did not connect, and the dashboard refreshes after the record is saved. Icebreaker prompts are static conversation suggestions.

## Waiting queue

**Join queue** searches using the checked saved target languages. **Leave queue** cancels waiting. The timer uses the server's join timestamp. Two people match automatically only when each speaks at least one language checked by the other. Native and proficient languages count, verified or not. The oldest compatible partner is selected; compatibility never relaxes with waiting time. The partner card is informational, with no accept or decline step. **Leave match** ends the pair for both users. Audio/video calls are separate work.

- One active entry per account. The tab that joins owns that entry; another tab can view the status but cannot cancel it.
- Refreshing, closing, or leaving the dashboard removes that tab's queue entry or ends its active match once its socket disconnect is detected. An unrelated tab disconnect does not cancel it.
- Reconnection synchronizes the current status without automatically joining again. A backend restart empties the queue.
- Queue requests reuse the existing session. Joining requires a username, native language, saved target language, and no active ban. Guidelines publishing and acceptance remain a dependency on the separate guidelines feature; this queue does not claim that guidelines were accepted.
- No queue tables, migrations, Redis, or separate server are required. Run one backend instance.

HTTP: `GET /queue` reads idle, waiting, or matched state; `POST /queue` joins with `{ "target_languages": ["fr", "es"], "connection_id": "socket-id" }`; `DELETE /queue` leaves waiting; `DELETE /match` ends a match. Both deletes use `{ "connection_id": "socket-id" }`. The browser uses the existing `/api` proxy. Socket.IO at `/socket.io` (browser path `/api/socket.io`) sends private `queue.state` updates and `match.ready` to the two owning sockets.

Run backend tests with `npm test -w @holathere/server`. With the local app running, run browser tests with `npm test` from the repository root.

## AI assistants

[docs/ai-agent-guide.md](docs/ai-agent-guide.md) is how to use Copilot or Claude on this repository. While `specs/specs.md` says Draft, that guide stays on questions.

## Local network testing

Run `npm run dev`. The client listens on `0.0.0.0:3000`, and local IPv4 addresses are allowed as development origins. On another device connected to the same Wi-Fi, open `http://<this-computer-LAN-IP>:3000`. The browser continues using the same-origin `/api` proxy. Sign in with two different accounts, save complementary spoken and target languages, and join from each device to test a mutual match.
