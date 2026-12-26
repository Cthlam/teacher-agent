import { NextResponse } from "next/server";
import { runAgent } from "@/lib/agent";
import { toAgentErrorInfo } from "@/lib/agent-error";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { AgentMode, AgentRequest } from "@/types";

export const POST = withUser(async (user, request: Request) => {
  try {
    const body: AgentRequest = await request.json();
    const { classroomId, message, activeNodeId, mode } = body;

    if (!classroomId || !message) {
      return NextResponse.json(
        { error: "classroomId and message are required" },
        { status: 400 }
      );
    }

    if (mode && mode !== "local" && mode !== "premium") {
      return NextResponse.json(
        { error: "mode must be either 'local' or 'premium'" },
        { status: 400 }
      );
    }

    const owned = await prisma.classroom.count({
      where: { id: classroomId, ownerId: user.id },
    });
    if (!owned) {
      return NextResponse.json({ error: "Classroom not found" }, { status: 404 });
    }

    const agentMode: AgentMode = mode || "local";
    const result = await runAgent(classroomId, message, activeNodeId, agentMode);
    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/agent error:", error);
    const { message, details } = toAgentErrorInfo(error);
    return NextResponse.json({ error: message, details }, { status: 500 });
  }
});
