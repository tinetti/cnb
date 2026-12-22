// Usage: node scripts/seed.ts "Name A" "Name B" ... > seed.sql   (players.token is unused since the shared group code; kept for the NOT NULL column)
// Then: npx wrangler d1 execute carnerdbuddies --remote --file seed.sql
// Set TEST_TOKEN_FILE=.test-token to also write the token of a player named "Test Player" there.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const names = process.argv.slice(2);
if (!names.length) throw new Error("pass player names as arguments");
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const rows = names.map((name) => ({ name, token: randomBytes(16).toString("base64url") }));
process.stdout.write(rows.map((r) => `INSERT INTO players (name, token) VALUES (${q(r.name)}, ${q(r.token)});`).join("\n") + "\n");
const test = rows.find((r) => r.name === "Test Player");
if (test && process.env.TEST_TOKEN_FILE) writeFileSync(process.env.TEST_TOKEN_FILE, test.token, { mode: 0o600 });
