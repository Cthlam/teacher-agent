import { NextResponse } from "next/server";
import { startSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password.mjs";

/** Creates the admin account. Only works while no account exists. */
export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();
    const name = typeof username === "string" ? username.trim().toLowerCase() : "";
    if (!name) {
      return NextResponse.json({ error: "Choose a username." }, { status: 400 });
    }
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.` },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(password);
    const admin = await prisma.$transaction(async (tx) => {
      if ((await tx.user.count()) > 0) return null;
      const user = await tx.user.create({
        data: { username: name, passwordHash, role: "admin" },
      });
      // Classrooms made before accounts existed go to the admin
      await tx.classroom.updateMany({
        where: { ownerId: null },
        data: { ownerId: user.id },
      });
      return user;
    });
    if (!admin) {
      return NextResponse.json(
        { error: "The admin account already exists. Reload the page to log in." },
        { status: 409 }
      );
    }

    await startSession(admin.id, request);
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/auth/setup error:", error);
    return NextResponse.json({ error: "Couldn't create the account. Please try again." }, { status: 500 });
  }
}
