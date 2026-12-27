import { NextResponse } from "next/server";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { QUIZ_RESULT } from "@/lib/quiz";

export const GET = withUser(async (
  user,
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const classroom = await prisma.classroom.findFirst({
      where: { id, ownerId: user.id },
      include: {
        nodes: { orderBy: { createdAt: "asc" } },
        edges: true,
        messages: { orderBy: { createdAt: "asc" } },
        quizzes: QUIZ_RESULT,
      },
    });

    if (!classroom) {
      return NextResponse.json({ error: "Classroom not found" }, { status: 404 });
    }

    return NextResponse.json(classroom);
  } catch (error) {
    console.error("GET /api/classrooms/[id] error:", error);
    return NextResponse.json({ error: "Failed to fetch classroom" }, { status: 500 });
  }
});

export const DELETE = withUser(async (
  user,
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { count } = await prisma.classroom.deleteMany({
      where: { id, ownerId: user.id },
    });
    if (count === 0) {
      return NextResponse.json({ error: "Classroom not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/classrooms/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete classroom" }, { status: 500 });
  }
});
