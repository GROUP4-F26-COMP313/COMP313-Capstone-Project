# HolaThere

HolaThere is a prototype for a live two-person language practice conversation. This repository is an npm workspace: the Next.js client is `apps/client`, and the API is `apps/server`.

## Prerequisites

- Node.js and npm. The package files do not set an `engines` field. Use a current Node.js and npm.
- PostgreSQL. Create the database yourself. This repository has no Docker Compose file.
- The secret values for the env files. Contact the project owner for those values.

## Install

From the repository root, after cloning:

```bash
npm install
npx playwright install
```

`npm install` installs the workspace packages, including `@playwright/test`. `npx playwright install` downloads the browsers Playwright drives.

## Environment

The server loads the repo-root `.env` with `node --env-file=../../.env`. Copy `.env.example` to `.env` in the repository root and fill in the values. `.env` is gitignored.

The server starts only when these are set:

- `GOOGLE_CLIENT_ID`
- `SESSION_SECRET`
- `DATABASE_URL`

`.env.example` also names `PORT`, `API_URL`, and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. With `PORT` unset, the server listens on port 4000.

The client reads its public variables from `apps/client/.env.local`. Copy `apps/client/.env.example` to that file. Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID` there. The sign-in page shows the Google button when that variable is set. `apps/client/.env.local` is gitignored.

`apps/client/.env.example` also names `API_URL` and `NEXT_PUBLIC_GOOGLE_CLIENT_SECRET`. The Next rewrite uses `API_URL` and defaults to `http://127.0.0.1:4000`. Leave `NEXT_PUBLIC_GOOGLE_CLIENT_SECRET` unset. The client code reads `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

Restart `npm run dev` after either env file changes. Ask the project owner for the secret values.

## Database

Create the PostgreSQL database and set `DATABASE_URL` in the root `.env`. Then apply the SQL:

```bash
npm run migrate
```

`npm run migrate` runs the server migrate script. It applies `apps/server/sql` in order: `001_init.sql`, `002_accounts.sql`, and `003_user_role.sql`. When an older `users` table already exists and has no `email` column, the script skips `001_init.sql` and still applies `002_accounts.sql` and `003_user_role.sql`.

## Run

```bash
npm run dev
```

`npm run dev` starts both workspaces. The client is http://127.0.0.1:3000. The API is http://127.0.0.1:4000. The browser talks to the API through the Next rewrite (`/api/*` on port 3000), not by calling port 4000 itself.

The root `dev` script starts the server, then uses PowerShell to wait three seconds before the client. `npm run dev:server` and `npm run dev:client` start one workspace each.

## Tests

### Playwright

Playwright does not start the app. Leave `npm run dev` running first. Tests open http://127.0.0.1:3000. `npm test` and `npm run test:e2e` both run that Playwright suite.

The whole suite:

```bash
npm run test:e2e
```

`npx playwright test` is the same run.

One file:

```bash
npx playwright test e2e/signup.spec.ts
```

The other files are `e2e/signup-password.spec.ts`, `e2e/login.spec.ts`, `e2e/login-injection.spec.ts`, and `e2e/session.spec.ts`.

One test by title:

```bash
npx playwright test -g "login by email"
```

### Accounts the browser tests expect

The project owner provides or seeds these accounts. Happy-path logins use the password `Sup3r-Secret!` from `e2e/support.ts`.

- `ada.signup@example.com` / `AdaSignup` — duplicate sign-up
- `ada.email@example.com` / `AdaByEmail` — duplicate email, and login by email
- username `AdaByName`, login identifier `adabyname` — duplicate username, and login by username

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

The test files are `accountRules.test.ts`, `adminGoogle.test.ts`, and `sessionBinding.test.ts`.

## AI assistants

[docs/ai-agent-guide.md](docs/ai-agent-guide.md) is how to use Copilot or Claude on this repository. While `specs/specs.md` says Draft, that guide stays on questions.
