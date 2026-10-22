import { readFileSync } from "fs";
import path from "path";
import { createPool } from "./pool";

async function seed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const pool = createPool(databaseUrl);
  try {
    const sql = readFileSync(
      path.join(__dirname, "..", "..", "sql", "seed_demo_accounts.sql"),
      "utf8",
    );
    await pool.query(sql);
    console.log("Applied sql/seed_demo_accounts.sql");
  } finally {
    await pool.end();
  }
}

seed().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Seed failed";
  console.error("Seed failed");
  console.error(message);
  process.exit(1);
});
