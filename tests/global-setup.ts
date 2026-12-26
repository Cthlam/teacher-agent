import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Points the tests at a throwaway database, never at prisma/dev.db */
export default function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "teacher-agent-test-"));
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;
  execSync("npx prisma db push", { stdio: "pipe", env: process.env });
  return () => rmSync(dir, { recursive: true, force: true });
}
