import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "./db";

const SESSION_COOKIE = "session";
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  username: string;
  role: string;
}

/** Only the hash is stored, so a copy of the database can't be used to log in */
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export async function startSession(userId: string, request: Request) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.session.create({
    data: { id: hashToken(token), userId, expiresAt },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(request.url).protocol === "https:",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { id: hashToken(token) } });
  }
  jar.delete(SESSION_COOKIE);
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: { select: { id: true, username: true, role: true } } },
  });
  return session && session.expiresAt > new Date() ? session.user : null;
}

/** Wraps an API route so it only runs for a logged-in user */
export function withUser<Args extends unknown[]>(
  handler: (user: SessionUser, ...args: Args) => Promise<Response>
) {
  return async (...args: Args): Promise<Response> => {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          error:
            "You've been logged out. Log in again in another tab, then come back and try again.",
        },
        { status: 401 }
      );
    }
    return handler(user, ...args);
  };
}
