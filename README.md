# COMP313-Capstone-Project

## Prerequisites

PostgreSQL is part of the local setup. [Setting up PostgreSQL](docs/postgresql-setup.md) walks through the download, a default install, starting the server, and creating the `holathere` database and its tables in pgAdmin.

## Local dashboard

With dependencies installed, the database migrated, and local environment files configured, run `npm run dev` from the repository root. Open http://127.0.0.1:3000 and sign in to reach `/dashboard`. Click your name in the top right for **Profile**, **Edit profile**, and **Log out**. Profile opens your saved information at `/profile/view`; Edit profile opens the existing editor at `/profile`. Both pages have a link back to the dashboard.

The dashboard reads the current account from `/api/profile`. The practice selector contains the account's saved target languages and defaults to the first one returned by the profile API. There is no separate primary target language in the current schema. With no saved targets, the selector shows N/A and links to the profile editor.

Speaking time, language statistics, and conversation history show N/A because those records are not available yet. Icebreaker prompts are static conversation suggestions.

## Waiting queue

**Find a partner** joins the in-memory waiting queue for the selected saved target language. **Leave queue** cancels the entry. The timer uses the server's join timestamp. Matchmaking and calls are separate features: joining does not connect you to another person yet.

- One active entry per account. The tab that joins owns that entry; another tab can view the status but cannot cancel it.
- Refreshing, closing, or leaving the dashboard removes that tab's entry once its socket disconnect is detected. An unrelated tab disconnect does not cancel it.
- Reconnection synchronizes the current status without automatically joining again. A backend restart empties the queue.
- Queue requests reuse the existing session. Joining requires a username, native language, saved target language, and no active ban. Guidelines publishing and acceptance remain a dependency on the separate guidelines feature; this queue does not claim that guidelines were accepted.
- No queue tables, migrations, Redis, or separate server are required. Run one backend instance.

HTTP: `GET /queue` reads the current state, `POST /queue` joins with `{ "target_language": "fr", "connection_id": "socket-id" }`, and `DELETE /queue` leaves with `{ "connection_id": "socket-id" }`. The browser uses the existing `/api` proxy. Socket.IO at `/socket.io` (browser path `/api/socket.io`) sends private `queue.state` events.

Run backend tests with `npm test -w @holathere/server`. With the local app running, run browser tests with `npm test` from the repository root.
