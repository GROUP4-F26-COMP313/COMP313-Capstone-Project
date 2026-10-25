import { readFileSync } from "fs";
import path from "path";
import { createPool } from "./pool";

async function nuke(): Promise<void> {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
        console.error("DATABASE_URL is required");
        process.exit(1);
    }
    const pool = createPool(databaseUrl);
    try {
    const nukeSql = readFileSync(path.join(__dirname, "../../sql/NUKE.sql"), "utf8");
    await pool.query(nukeSql);
    console.log("Applied sql/NUKE.sql");
    } finally {
        await pool.end();
    }
}

nuke().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Nuke failed";
  console.error("Nuke failed");
  console.error(message);
  process.exit(1);
});