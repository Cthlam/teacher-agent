import { NextResponse } from "next/server";
import { toAgentErrorInfo } from "@/lib/agent-error";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateQuiz } from "@/lib/quiz";

export const POST = withUser(async (
  user,
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { mode } = await request.json();
    const node = await prisma.node.findFirst({
      where: { id, classroom: { ownerId: user.id } },
    });
    if (!node) {
      return NextResponse.json({ error: "This note no longer exists." }, { status: 404 });
    }

    const quiz = await generateQuiz(node, mode === "premium" ? "premium" : "local");
    return NextResponse.json(quiz, { status: 201 });
  } catch (error) {
    console.error("POST /api/nodes/[id]/quiz error:", error);
    const { message, details } = toAgentErrorInfo(error);
    return NextResponse.json({ error: message, details }, { status: 500 });
  }
});
