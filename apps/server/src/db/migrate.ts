import { readFileSync } from "fs";
import path from "path";
import { createPool } from "./pool";

async function migrate(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const pool = createPool(databaseUrl);
  try {
    const table = await pool.query<{ name: string | null }>(
      "SELECT to_regclass('public.users') AS name",
    );
    const usersExist = Boolean(table.rows[0]?.name);
    let emailColumn = false;
    if (usersExist) {
      const column = await pool.query(
        `SELECT 1
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email'`,
      );
      emailColumn = (column.rowCount ?? 0) > 0;
    }
    if (!usersExist || emailColumn) {
      await applyFile(pool, "001_init.sql");
    }
    await applyFile(pool, "002_accounts.sql");
    await applyFile(pool, "003_user_role.sql");
    await applyFile(pool, "004_certificate_submissions.sql");
    await applyFile(pool, "005_call_sessions.sql");
    await applyFile(pool, "006_guidelines.sql");
    await applyFile(pool, "007_certificate_review_reason.sql");
    await applyFile(pool, "008_recording_clips.sql");
    await applyFile(pool, "009_recording_clips_remove_media_type.sql");
    await applyFile(pool, "010_reviews.sql");
    await applyFile(pool, "011_misconduct_reports.sql");
    await applyFile(pool, "012_friendships.sql");
    await applyFile(pool, "013_report_decisions.sql");
    await applyFile(pool, "014_conversations.sql");
    await applyFile(pool, "015_report_prior_state.sql");
    await applyFile(pool, "016_report_outcome_notices.sql");
    await applyFile(pool, "017_review_reason.sql");
    await applyFile(pool, "018_blocks.sql");
    await applyFile(pool, "019_call_kind_rerequest.sql");
    await applyFile(pool, "019_reputation_matchmaking.sql");
    await applyFile(pool, "020_reputation_details.sql");
  } finally {
    await pool.end();
  }
}

async function applyFile(
  pool: ReturnType<typeof createPool>,
  fileName: string,
): Promise<void> {
  const sql = readFileSync(path.join(__dirname, "..", "..", "sql", fileName), "utf8");
  await pool.query(sql);
  console.log(`Applied sql/${fileName}`);
}

migrate().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Migration failed";
  console.error("Migration failed");
  console.error(message);
  process.exit(1);
});
