import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const sqlDir = path.join(__dirname, "..", "sql");
const numbered = /^(\d{3})_[a-z0-9_]+\.sql$/;

test("numbered SQL files are unique, contiguous, and applied in that order", () => {
  const files = readdirSync(sqlDir).filter((name) => numbered.test(name)).sort();
  const numbers = files.map((name) => name.slice(0, 3));
  assert.deepEqual(new Set(numbers).size, numbers.length);
  assert.deepEqual(numbers, numbers.map((_, index) => String(index + 1).padStart(3, "0")));

  const migrate = readFileSync(path.join(__dirname, "..", "src", "db", "migrate.ts"), "utf8");
  const applied = [...migrate.matchAll(/applyFile\(pool, "(\d{3}_[a-z0-9_]+\.sql)"\)/g)].map((match) => match[1]);
  assert.deepEqual(applied, files);

  const created = files.flatMap((name) => {
    const sql = readFileSync(path.join(sqlDir, name), "utf8");
    return [...sql.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/g)].map((match) => match[1]);
  });
  const nuke = readFileSync(path.join(sqlDir, "NUKE.sql"), "utf8");
  const dropped = [...nuke.matchAll(/^\s+([a-z_]+),?$/gm)].map((match) => match[1]);
  assert.deepEqual([...created].sort(), [...dropped].sort());
  assert.match(nuke, /DROP FUNCTION IF EXISTS open_reputation_warning\(\)/);
});
