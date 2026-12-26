// Copies the database before its structure changes. Runs as part of `npm run db:push`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error: console.error });

const url = process.env.DATABASE_URL ?? "";
// Prisma reads relative paths from the folder that holds schema.prisma
const source = path.resolve("prisma", url.replace(/^file:/, "").split("?")[0]);

if (url.startsWith("file:") && existsSync(source)) {
  const folder = path.join(path.dirname(source), "backups");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(folder, `${path.parse(source).name}-${stamp}.db`);
  mkdirSync(folder, { recursive: true });
  copyFileSync(source, target);
  console.log(`Backed up your database to ${path.relative(process.cwd(), target)}`);
}
