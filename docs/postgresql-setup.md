# Setting up PostgreSQL

HolaThere stores accounts and profiles in a local PostgreSQL database named `holathere`. This guide starts at the download page, installs with the default options, starts the server, and creates that database and its tables in pgAdmin. You do not need prior PostgreSQL experience.

## Download the package

Open [https://www.postgresql.org/download/](https://www.postgresql.org/download/).

Choose your operating system and download the installer package. On Windows, the download page links to the EnterpriseDB installer. Take the latest stable version offered there.

The steps below follow that Windows installer. On macOS or Linux, install the package linked for your system, keep the server port at **5432**, then continue at [Open pgAdmin](#open-pgadmin).

## Install

Run the installer. On each page, keep the value already filled in:

- Installation directory
- Components: PostgreSQL Server, pgAdmin 4, Stack Builder, and Command Line Tools
- Data directory
- Port **5432**
- Locale

The password page is the exception. It has no default. Choose a password for the database user `postgres` and store it somewhere you can find again. The app connects as this user. Do not put the password in the repository.

On the last page, the installer may offer to launch Stack Builder. Clear that checkbox. If Stack Builder opens, close it without installing extra packages. This project does not use them.

The installer starts the database server when setup finishes.

## Start the server

The server runs as a Windows service and is set to start automatically.

1. Open the Start menu, search for **Services**, and open it.
2. Find the service whose name starts with `postgresql-x64-`. The number at the end is the version you installed.
3. Confirm **Status** is **Running**. If it is blank or **Stopped**, right-click the service and choose **Start**.

Leave the startup type as **Automatic**.

## Open pgAdmin

pgAdmin is the graphical tool installed with PostgreSQL. It opens in a browser window.

1. Open the Start menu and launch **pgAdmin 4**.
2. The first launch asks for a master password. This password only unlocks pgAdmin on this computer. It is separate from the `postgres` password you chose during install.
3. In the left-hand browser, expand **Servers**, then the **PostgreSQL** entry.
4. When prompted, enter the `postgres` password from installation. You can check **Save Password** so pgAdmin stores it behind the master password.

A connected server, with no error on that node, means PostgreSQL is running. If the connection is refused, return to Services and start the `postgresql-x64-` service, then right-click the server in pgAdmin and choose **Refresh**.

## Create the `holathere` database

The app expects a database named `holathere` on port 5432. Create it from the server you just connected. Do not put the application tables in the built-in `postgres` database.

1. Expand the connected server and select **Databases**.
2. Right-click **Databases**, then choose **Create** → **Database...**.
3. On the **General** tab, set **Database** to `holathere`.
4. Leave **Owner** as `postgres`. Leave the other tabs as they are. Encoding stays UTF8.
5. Click **Save**.

`holathere` appears under **Databases**. If it does not, right-click **Databases** and choose **Refresh**.

## Create the tables

Create the empty `holathere` database as above, set `DATABASE_URL` in the root `.env`, install dependencies, then apply the schema from the repository root:

```bash
npm run migrate
```

That command is the supported path. It runs every file named in `apps/server/src/db/migrate.ts`, in that order, including friendships, conversations, blocks, reviews, reports, recordings, and reputation indexes. The current list is in the root [README](../README.md#database). Do not stop after `005_call_sessions.sql`, and do not build the tables by hand. `NUKE.sql` is not part of migrate.

After migrate finishes, expand **holathere** → **Schemas** → **public** → **Tables** and choose **Refresh**. The earliest scripts create `users`, `profiles`, `proficient_languages`, `target_languages`, `certificate_submissions`, `call_sessions`, and `call_participants`. Later scripts add the rest.

Use the Query Tool only when you are applying that same full list yourself. For each file: right-click **holathere**, choose **Query Tool** (the toolbar must show `holathere`), open the file, and execute it. Read **Messages** before the next file.

## Connection string

In the repo-root `.env`, set `DATABASE_URL` to the database you just created. Replace `YOUR_PASSWORD` with the `postgres` password from installation:

```text
postgres://postgres:YOUR_PASSWORD@localhost:5432/holathere
```

If the password contains `@`, `:`, `/`, `#`, or `%`, encode that character in the URL (`@` becomes `%40`). The password stays in `.env` only. Ask the project owner before replacing a shared secret value.

## Tips for pgAdmin

- The tree on the left is the object browser. Select an object before you open a tool, so the tool runs against that object. The Query Tool toolbar names the current database.
- Actions live on the right-click menu: **Create**, **Refresh**, **Query Tool**, **View/Edit Data**, and **Properties**.
- After you create or change something, right-click its parent and choose **Refresh** if the tree still shows the old list.
- **Messages** is where a script reports success or failure. **Data Output** is where a `SELECT` shows rows.
- To look at rows without writing SQL, right-click a table under `holathere` → **Schemas** → **public** → **Tables**, then choose **View/Edit Data** → **All Rows**. Editing a cell and saving writes that change back to the table.
- The master password opens pgAdmin. The `postgres` password opens the database server. A prompt that appears as soon as pgAdmin launches is the master password.
- The dashboard you see when you select the server shows whether the server is connected and how many sessions it has. It does not replace Services when the Windows service is stopped.
- Stack Builder is optional. Closing it does not stop the database server.
