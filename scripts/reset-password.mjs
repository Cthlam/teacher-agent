// Sets a new password from the terminal: npm run reset-password [-- username]
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../src/lib/password.mjs";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error: console.error });

const prisma = new PrismaClient();
// Swallow the echo so the password doesn't show on screen
const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
const input = createInterface({
  input: process.stdin,
  output: silent,
  terminal: process.stdin.isTTY,
});
input.on("SIGINT", () => process.exit(1));
const lines = input[Symbol.asyncIterator]();
async function askHidden(question) {
  process.stdout.write(question);
  const { value = "" } = await lines.next();
  process.stdout.write("\n");
  return value;
}

try {
  const username = process.argv[2]?.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: username ? { username } : { role: "admin" },
  });
  if (!user) {
    throw new Error(
      username
        ? `There's no account called "${username}".`
        : "There's no admin account yet. Open the app to create one."
    );
  }

  console.log(`Setting a new password for "${user.username}".`);
  const password = await askHidden("New password (hidden while you type): ");
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Use at least ${MIN_PASSWORD_LENGTH} characters. Nothing was changed.`);
  }
  if ((await askHidden("Repeat it: ")) !== password) {
    throw new Error("The two passwords don't match. Nothing was changed.");
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password) },
    }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
  ]);
  console.log("Done. Every browser has been logged out, so log in with the new password.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  input.close();
  await prisma.$disconnect();
}
