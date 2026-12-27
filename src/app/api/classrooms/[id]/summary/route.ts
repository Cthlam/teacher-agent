import { NextResponse } from "next/server";
import { toAgentErrorInfo } from "@/lib/agent-error";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { updateSummary } from "@/lib/summary";

export const POST = withUser(async (
  user,
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { mode } = await request.json();
    const owned = await prisma.classroom.count({
      where: { id, ownerId: user.id },
    });
    if (!owned) {
      return NextResponse.json({ error: "Classroom not found" }, { status: 404 });
    }

    const summary = await updateSummary(id, mode === "premium" ? "premium" : "local");
    return NextResponse.json({ summary });
  } catch (error) {
    console.error("POST /api/classrooms/[id]/summary error:", error);
    const { message, details } = toAgentErrorInfo(error);
    return NextResponse.json({ error: message, details }, { status: 500 });
  }
});
