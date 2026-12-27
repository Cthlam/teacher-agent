import { NextResponse } from "next/server";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { trackProgress } from "@/lib/progress";
import { QUIZ_RESULT } from "@/lib/quiz";
import type { QuizResult } from "@/types";

export const GET = withUser(async (user) => {
  try {
    const classrooms = await prisma.classroom.findMany({
      where: { ownerId: user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        _count: { select: { nodes: true, messages: true } },
        nodes: { select: { id: true } },
        quizzes: QUIZ_RESULT,
      },
    });
    return NextResponse.json(
      classrooms.map(({ nodes, quizzes, ...classroom }) => {
        const progress = [
          ...trackProgress(nodes, quizzes as unknown as QuizResult[]).values(),
        ];
        return {
          ...classroom,
          knownNodes: progress.filter((p) => p.level === "known").length,
          dueNodes: progress.filter((p) => p.isDue).length,
        };
      })
    );
  } catch (error) {
    console.error("GET /api/classrooms error:", error);
    return NextResponse.json({ error: "Failed to fetch classrooms" }, { status: 500 });
  }
});

export const POST = withUser(async (user, request: Request) => {
  try {
    const { title, subject, description } = await request.json();
    if (!title || !subject) {
      return NextResponse.json(
        { error: "title and subject are required" },
        { status: 400 }
      );
    }

    const classroom = await prisma.classroom.create({
      data: { title, subject, description, ownerId: user.id },
    });

    return NextResponse.json(classroom, { status: 201 });
  } catch (error) {
    console.error("POST /api/classrooms error:", error);
    return NextResponse.json({ error: "Failed to create classroom" }, { status: 500 });
  }
});
