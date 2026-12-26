import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth";

export async function POST() {
  try {
    await endSession();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("POST /api/auth/logout error:", error);
    return NextResponse.json({ error: "Couldn't log out. Please try again." }, { status: 500 });
  }
}
