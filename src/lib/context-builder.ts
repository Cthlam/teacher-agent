import { prisma } from "./db";
import { type NodeProgress, trackProgress } from "./progress";
import { missedQuestions, QUIZ_RESULT } from "./quiz";
import type { KnowledgeNode, KnowledgeEdge, QuizResult } from "@/types";

export interface ClassroomContext {
  subject: string;
  title: string;
  learningGoal?: string | null;
  summary?: string | null;
  summarizedMessages: number;
  allNodes: KnowledgeNode[];
  allEdges: KnowledgeEdge[];
  activeNode?: KnowledgeNode | null;
  neighborNodes: KnowledgeNode[];
  recentNodes: KnowledgeNode[];
  progress: Map<string, NodeProgress>;
  /** Questions the student got wrong in the last quiz on the active node */
  missedQuestions: string[];
}

export async function buildClassroomContext(
  classroomId: string,
  activeNodeId?: string | null
): Promise<ClassroomContext> {
  const classroom = await prisma.classroom.findUnique({
    where: { id: classroomId },
    include: {
      nodes: { orderBy: { updatedAt: "desc" } },
      edges: true,
      quizzes: QUIZ_RESULT,
    },
  });

  if (!classroom) {
    throw new Error(`Classroom ${classroomId} not found`);
  }

  const allNodes = classroom.nodes as unknown as KnowledgeNode[];
  const allEdges = classroom.edges as unknown as KnowledgeEdge[];

  let activeNode: KnowledgeNode | null = null;
  let neighborNodes: KnowledgeNode[] = [];

  if (activeNodeId) {
    activeNode = allNodes.find((n) => n.id === activeNodeId) ?? null;

    if (activeNode) {
      const connectedEdges = allEdges.filter(
        (e) => e.sourceId === activeNodeId || e.targetId === activeNodeId
      );
      const neighborIds = new Set<string>();
      for (const edge of connectedEdges) {
        if (edge.sourceId !== activeNodeId) neighborIds.add(edge.sourceId);
        if (edge.targetId !== activeNodeId) neighborIds.add(edge.targetId);
      }
      neighborNodes = allNodes.filter((n) => neighborIds.has(n.id));
    }
  }

  const recentNodes = allNodes.slice(0, 8);

  return {
    subject: classroom.subject,
    title: classroom.title,
    learningGoal: classroom.description,
    summary: classroom.summary,
    summarizedMessages: classroom.summarizedMessages,
    allNodes,
    allEdges,
    activeNode,
    neighborNodes,
    recentNodes,
    progress: trackProgress(allNodes, classroom.quizzes as unknown as QuizResult[]),
    missedQuestions: activeNode ? await missedQuestions(activeNode.id) : [],
  };
}

function describeProgress(progress?: NodeProgress): string {
  if (!progress || progress.score === null) return "";
  const due = progress.isDue ? ", due for review" : "";
  return `; student knows it ${Math.round(progress.score * 100)}%${due}`;
}

export function formatContextForPrompt(ctx: ClassroomContext): string {
  const lines: string[] = [];

  lines.push(`## Classroom: "${ctx.title}" — Subject: ${ctx.subject}`);
  if (ctx.learningGoal?.trim()) {
    lines.push(`Student's learning goal: ${ctx.learningGoal.trim()}`);
  }
  lines.push(`Total nodes in knowledge graph: ${ctx.allNodes.length}`);
  lines.push("");

  if (ctx.summary) {
    lines.push(`### Story So Far`);
    lines.push(
      `A summary of the older part of this conversation, which the student also sees. Links look like [Title](note:ID) and point to nodes; read one with get_node_content when it matters.`
    );
    lines.push(ctx.summary);
    lines.push("");
  }

  if (ctx.activeNode) {
    lines.push(`### Currently Viewing Node`);
    lines.push(`**ID:** ${ctx.activeNode.id}`);
    lines.push(`**Title:** ${ctx.activeNode.title}`);
    lines.push(`**Type:** ${ctx.activeNode.nodeType}`);
    lines.push(`**Content:**`);
    lines.push(ctx.activeNode.content);
    lines.push("");
    if (ctx.missedQuestions.length > 0) {
      lines.push(`**Quiz questions the student got wrong on this node:**`);
      for (const question of ctx.missedQuestions) lines.push(`- ${question}`);
      lines.push("");
    }

    if (ctx.neighborNodes.length > 0) {
      lines.push(`### Connected Nodes (${ctx.neighborNodes.length})`);
      for (const node of ctx.neighborNodes) {
        lines.push(`- **[${node.id}] ${node.title}** (${node.nodeType})`);
        // Show first 200 chars of neighbor content for context
        const preview = node.content.slice(0, 200);
        lines.push(`  ${preview}${node.content.length > 200 ? "..." : ""}`);
      }
      lines.push("");
    }
  }

  // Always show a map of all node titles so the agent knows what exists
  if (ctx.allNodes.length > 0) {
    lines.push(`### All Nodes in Graph`);
    for (const node of ctx.allNodes) {
      const edgeCount =
        ctx.allEdges.filter(
          (e) => e.sourceId === node.id || e.targetId === node.id
        ).length;
      lines.push(
        `- [${node.id}] **${node.title}** (${node.nodeType}, ${edgeCount} connections${describeProgress(ctx.progress.get(node.id))})`
      );
    }
  }

  return lines.join("\n");
}
