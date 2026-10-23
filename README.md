# COMP313-Capstone-Project

## Prerequisites

PostgreSQL is part of the local setup. [Setting up PostgreSQL](docs/postgresql-setup.md) walks through the download, a default install, starting the server, and creating the `holathere` database and its tables in pgAdmin.

## Local dashboard

With dependencies installed, the database migrated, and local environment files configured, run `npm run dev` from the repository root. Open http://127.0.0.1:3000 and sign in to reach `/dashboard`. Use **Edit profile** in the top right to update your profile, then **Dashboard** to return.

The dashboard reads the current account from `/api/profile`. The practice selector contains the account's saved target languages and defaults to the first one returned by the profile API. There is no separate primary target language in the current schema. With no saved targets, the selector shows N/A and links to the profile editor.

Speaking time, language statistics, and conversation history show N/A because those records are not available yet. **Find a partner** is disabled; this change does not implement a queue, matching, calls, or database migrations. Icebreaker prompts are static conversation suggestions.
