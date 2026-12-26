import { NextResponse } from "next/server";
import { withUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const GET = withUser(async (
  user,
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const node = await prisma.node.findFirst({
      where: { id, classroom: { ownerId: user.id } },
      include: {
        sourceEdges: true,
        targetEdges: true,
      },
    });

    if (!node) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }

    return NextResponse.json(node);
  } catch (error) {
    console.error("GET /api/nodes/[id] error:", error);
    return NextResponse.json({ error: "Failed to fetch node" }, { status: 500 });
  }
});

export const PUT = withUser(async (
  user,
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { title, content, posX, posY, posZ, baseUpdatedAt } =
      await request.json();

    const updateData: Record<string, unknown> = {};
    if (title !== undefined) updateData.title = title;
    if (content !== undefined) updateData.content = content;
    if (posX !== undefined) updateData.posX = posX;
    if (posY !== undefined) updateData.posY = posY;
    if (posZ !== undefined) updateData.posZ = posZ;

    // With baseUpdatedAt, only save if the node hasn't changed since the
    // editor loaded it, so neither version is overwritten unnoticed.
    const { count } = await prisma.node.updateMany({
      where: {
        id,
        classroom: { ownerId: user.id },
        ...(baseUpdatedAt && { updatedAt: new Date(baseUpdatedAt) }),
      },
      data: updateData,
    });
    const node = await prisma.node.findFirst({
      where: { id, classroom: { ownerId: user.id } },
    });

    if (!node) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }
    if (count === 0) {
      return NextResponse.json(
        { error: "Node was changed elsewhere", current: node },
        { status: 409 }
      );
    }
    return NextResponse.json(node);
  } catch (error) {
    console.error("PUT /api/nodes/[id] error:", error);
    return NextResponse.json({ error: "Failed to update node" }, { status: 500 });
  }
});

export const DELETE = withUser(async (
  user,
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await params;
    const { count } = await prisma.node.deleteMany({
      where: { id, classroom: { ownerId: user.id } },
    });
    if (count === 0) {
      return NextResponse.json({ error: "Node not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/nodes/[id] error:", error);
    return NextResponse.json({ error: "Failed to delete node" }, { status: 500 });
  }
});
