import { NextResponse } from "next/server";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { saveQuizResult } from "@/lib/quiz";

export const POST = withUser(async (
  user,
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { answers } = await request.json();
    const quiz = await prisma.quiz.findFirst({
      where: { id, classroom: { ownerId: user.id } },
    });
    if (!quiz) {
      return NextResponse.json({ error: "Quiz not found" }, { status: 404 });
    }

    const result = await saveQuizResult(quiz, answers);
    if (!result) {
      return NextResponse.json(
        { error: "answers must hold one option number per question" },
        { status: 400 }
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/quizzes/[id]/result error:", error);
    return NextResponse.json({ error: "Failed to save quiz result" }, { status: 500 });
  }
});
