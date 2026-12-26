import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password.mjs";

export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();
    if (typeof username !== "string" || typeof password !== "string") {
      return NextResponse.json({ error: "Enter your username and password." }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { username: username.trim().toLowerCase() },
    });
    // Do the same slow work for unknown names, so timing doesn't reveal them
    const valid = user
      ? await verifyPassword(password, user.passwordHash)
      : (await hashPassword(password), false);
    if (!user || !valid) {
      return NextResponse.json({ error: "Wrong username or password." }, { status: 401 });
    }

    await startSession(user.id, request);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("POST /api/auth/login error:", error);
    return NextResponse.json({ error: "Couldn't log in. Please try again." }, { status: 500 });
  }
}
