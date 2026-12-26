import { NextResponse } from "next/server";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const DELETE = withUser(async (user, request: Request) => {
  try {
    const { id } = await request.json();
    const { count } = await prisma.edge.deleteMany({
      where: { id: String(id), classroom: { ownerId: user.id } },
    });
    if (count === 0) {
      return NextResponse.json({ error: "Edge not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/edges error:", error);
    return NextResponse.json({ error: "Failed to delete edge" }, { status: 500 });
  }
});
