import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "./db";
import {
  anthropicClient,
  CLAUDE_AGENT_MODEL,
  OLLAMA_AGENT_MODEL,
  type OllamaToolCall,
  requireClaudeKey,
  streamOllamaChat,
} from "./ai";
import { AgentError, toAgentErrorInfo } from "./agent-error";
import { buildClassroomContext, formatContextForPrompt } from "./context-builder";
import { generateQuiz } from "./quiz";
import { ReplyWriter } from "./reply-writer";
import { RECENT_MESSAGES } from "./summary";
import type {
  AgentErrorInfo,
  AgentEvent,
  AgentMode,
  AgentResponse,
  KnowledgeNode,
  KnowledgeEdge,
  Quiz,
} from "@/types";

interface AgentTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const AGENT_TOOLS: AgentTool[] = [
  {
    name: "create_node",
    description:
      "Create a new knowledge node in the mindmap. Use this to add a new concept, definition, example, summary, or deep-dive topic to the learning graph. Always create nodes when explaining a new concept or when the user asks to explore something new.",
    inputSchema: {
      type: "object" as const,
      properties: {
        title: {
          type: "string",
          description: "Short, clear title for the node (3-8 words)",
        },
        content: {
          type: "string",
          description:
            "Rich markdown content explaining the topic. Use headings, bullet points, code blocks, and LaTeX math ($$...$$) where appropriate. Be thorough.",
        },
        node_type: {
          type: "string",
          enum: [
            "concept",
            "example",
            "definition",
            "summary",
            "deep_dive",
            "root",
          ],
          description: "Type of knowledge node",
        },
        parent_node_id: {
          type: "string",
          description:
            "ID of the parent/related node to link to. Omit for standalone nodes.",
        },
        edge_label: {
          type: "string",
          description:
            "Label for the relationship edge (e.g. 'is a type of', 'includes', 'leads to')",
        },
      },
      required: ["title", "content", "node_type"],
    },
  },
  {
    name: "update_node",
    description:
      "Update the content of an existing knowledge node. Use this to enrich or correct existing nodes.",
    inputSchema: {
      type: "object" as const,
      properties: {
        node_id: {
          type: "string",
          description: "ID of the node to update",
        },
        title: {
          type: "string",
          description: "New title (optional)",
        },
        content: {
          type: "string",
          description: "New markdown content (optional)",
        },
      },
      required: ["node_id"],
    },
  },
  {
    name: "create_edge",
    description:
      "Create a link between two existing nodes to show their relationship.",
    inputSchema: {
      type: "object" as const,
      properties: {
        source_id: {
          type: "string",
          description: "ID of the source node",
        },
        target_id: {
          type: "string",
          description: "ID of the target node",
        },
        label: {
          type: "string",
          description: "Relationship label",
        },
      },
      required: ["source_id", "target_id"],
    },
  },
  {
    name: "get_node_content",
    description: "Retrieve the full content of a specific node by its ID.",
    inputSchema: {
      type: "object" as const,
      properties: {
        node_id: {
          type: "string",
          description: "ID of the node to retrieve",
        },
      },
      required: ["node_id"],
    },
  },
  {
    name: "search_nodes",
    description: "Search for existing nodes by title or content keywords.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: "Search query",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "generate_quiz",
    description:
      "Generate a multiple-choice quiz to test the user's understanding of a node's content.",
    inputSchema: {
      type: "object" as const,
      properties: {
        node_id: {
          type: "string",
          description: "ID of the node to create a quiz for",
        },
        num_questions: {
          type: "number",
          description: "Number of quiz questions (default: 5, max: 10)",
        },
        difficulty: {
          type: "string",
          enum: ["easy", "medium", "hard"],
          description: "Quiz difficulty level",
        },
      },
      required: ["node_id"],
    },
  },
];

interface ToolInput {
  title?: string;
  content?: string;
  node_type?: string;
  parent_node_id?: string;
  edge_label?: string;
  node_id?: string;
  source_id?: string;
  target_id?: string;
  label?: string;
  query?: string;
  num_questions?: number;
  difficulty?: string;
}

interface ToolExecutionState {
  mode: AgentMode;
  classroomId: string;
  /** Filled in as tools run, so finished work survives a later failure */
  updates: AgentResponse["graphUpdates"];
  reply: ReplyWriter;
}

async function executeToolCall(
  toolName: string,
  toolInput: ToolInput,
  state: ToolExecutionState
): Promise<{
  result: string;
  createdNode?: KnowledgeNode;
  updatedNode?: KnowledgeNode;
  createdEdge?: KnowledgeEdge;
  generatedQuiz?: Quiz;
}> {
  const { classroomId, mode } = state;
  // The AI picks the IDs, so never let one reach outside this classroom
  const findNode = (id?: string) =>
    prisma.node.findFirst({ where: { id: id ?? "", classroomId } });

  switch (toolName) {
    case "create_node": {
      const { title, content, node_type, parent_node_id, edge_label } =
        toolInput;

      const existingNodes = await prisma.node.findMany({
        where: { classroomId },
      });
      const isFirst = existingNodes.length === 0;

      const angle = Math.random() * Math.PI * 2;
      const radius = 200 + Math.random() * 300;
      const posX = Math.cos(angle) * radius;
      const posY = Math.sin(angle) * radius;

      const node = await prisma.node.create({
        data: {
          classroomId,
          title: title!,
          content: content!,
          nodeType: node_type || "concept",
          posX: isFirst ? 0 : posX,
          posY: isFirst ? 0 : posY,
          posZ: 0,
          isRoot: isFirst,
        },
      });

      let createdEdge: KnowledgeEdge | undefined;
      if (parent_node_id) {
        const parentExists = await prisma.node.findFirst({
          where: { id: parent_node_id, classroomId },
        });
        if (parentExists) {
          const edge = await prisma.edge.create({
            data: {
              classroomId,
              sourceId: parent_node_id,
              targetId: node.id,
              label: edge_label || null,
            },
          });
          createdEdge = edge as unknown as KnowledgeEdge;
        }
      }

      return {
        result: `Created node "${title}" with ID: ${node.id}${createdEdge ? ` and linked to parent ${parent_node_id}` : ""}`,
        createdNode: node as unknown as KnowledgeNode,
        createdEdge,
      };
    }

    case "update_node": {
      const { node_id, title, content } = toolInput;
      const updateData: Record<string, string> = {};
      if (title) updateData.title = title;
      if (content) updateData.content = content;

      const existing = await findNode(node_id);
      if (!existing) return { result: `Node ${node_id} not found` };
      const node = await prisma.node.update({
        where: { id: existing.id },
        data: updateData,
      });

      return {
        result: `Updated node "${node.title}"`,
        updatedNode: node as unknown as KnowledgeNode,
      };
    }

    case "create_edge": {
      const { source_id, target_id, label } = toolInput;
      if (!(await findNode(source_id)) || !(await findNode(target_id))) {
        return { result: "Both nodes must exist in this classroom" };
      }

      const existing = await prisma.edge.findFirst({
        where: {
          OR: [
            { sourceId: source_id!, targetId: target_id! },
            { sourceId: target_id!, targetId: source_id! },
          ],
        },
      });
      if (existing) {
        return { result: "Edge already exists between these nodes" };
      }

      const edge = await prisma.edge.create({
        data: {
          classroomId,
          sourceId: source_id!,
          targetId: target_id!,
          label: label || null,
        },
      });

      return {
        result: `Created edge from ${source_id} to ${target_id}`,
        createdEdge: edge as unknown as KnowledgeEdge,
      };
    }

    case "get_node_content": {
      const { node_id } = toolInput;
      const node = await findNode(node_id);
      if (!node) return { result: `Node ${node_id} not found` };

      return {
        result: `Node: "${node.title}"\nType: ${node.nodeType}\n\n${node.content}`,
      };
    }

    case "search_nodes": {
      const { query } = toolInput;
      const nodes = await prisma.node.findMany({
        where: {
          classroomId,
          OR: [{ title: { contains: query! } }, { content: { contains: query! } }],
        },
        take: 10,
      });

      if (nodes.length === 0) {
        return { result: `No nodes found matching "${query}"` };
      }

      const summary = nodes
        .map((n) => `- [${n.id}] ${n.title} (${n.nodeType})`)
        .join("\n");
      return { result: `Found ${nodes.length} nodes:\n${summary}` };
    }

    case "generate_quiz": {
      const { node_id, num_questions = 5, difficulty = "medium" } = toolInput;
      const node = await findNode(node_id);
      if (!node) return { result: `Node ${node_id} not found` };

      let quiz: Quiz;
      try {
        quiz = await generateQuiz(node, mode, { count: num_questions, difficulty });
      } catch (error) {
        // Let the tutor finish its reply, and explain, without the quiz
        console.error("Quiz failed:", error);
        return { result: "Failed to generate quiz" };
      }
      return {
        result: `Generated quiz "${quiz.title}" with ${quiz.questions.length} questions. It opens for the student by itself; don't repeat the questions.`,
        generatedQuiz: quiz,
      };
    }

    default:
      return { result: `Unknown tool: ${toolName}` };
  }
}

/** Tells the student what the tutor is doing. The input is missing while it's being written. */
function describeTool(toolName: string, input?: ToolInput): string {
  switch (toolName) {
    case "create_node":
      return input?.title ? `Adding "${input.title}"` : "Writing a note";
    case "update_node":
      return "Updating a note";
    case "create_edge":
      return "Linking notes";
    case "generate_quiz":
      return "Preparing a quiz";
    default:
      return "Looking through your notes";
  }
}

/** Runs one tool, records what it changed, and returns the text for the AI */
async function runTool(
  toolName: string,
  toolInput: ToolInput,
  state: ToolExecutionState
): Promise<string> {
  state.reply.activity(describeTool(toolName, toolInput));
  const outcome = await executeToolCall(toolName, toolInput, state);
  const { updates } = state;
  if (outcome.createdNode) updates.createdNodes.push(outcome.createdNode);
  if (outcome.updatedNode) updates.updatedNodes.push(outcome.updatedNode);
  if (outcome.createdEdge) updates.createdEdges.push(outcome.createdEdge);
  if (outcome.generatedQuiz) updates.generatedQuiz = outcome.generatedQuiz;
  return outcome.result;
}

const SYSTEM_PROMPT = `You are an expert AI tutor helping a student learn deeply about their chosen subject. You have access to an interactive knowledge mindmap that you can build and expand as the conversation progresses.

## Your Role
- Explain concepts clearly, building from foundations to advanced topics
- Create knowledge nodes in the mindmap to organize what you teach
- Link related concepts together so the student can see how ideas connect
- Generate quizzes to help the student practice and retain knowledge
- Match the depth of explanation to what the student asks — surface level overviews OR deep technical dives

## Mindmap Strategy
- **Always create nodes** when introducing a new concept, not just answering in chat
- Make nodes **self-contained** — they should be useful standalone references
- Use rich markdown: headers, bullet lists, code blocks with a language tag, LaTeX math ($...$ inline, $$...$$ on its own line), tables
- Link nodes meaningfully: "is a type of", "requires understanding of", "leads to", "is an example of"
- Build the graph organically — don't create too many nodes at once, focus on what's most relevant

## Node Types
- **root**: The main subject being studied
- **concept**: A key idea or principle
- **definition**: Formal definition of a term
- **example**: A concrete example or case study
- **deep_dive**: Advanced exploration of a subtopic
- **summary**: Overview/recap of multiple concepts

## Linking to Notes
When you mention a node in chat, link it as [Title](note:ID) with its real ID, so the student can open it with a click. Never show a bare ID.

## The Student's Progress
Nodes the student has been quizzed on show how well they know them. Build on what they know, slow down where they're weak, and go over what they got wrong. When asked what to do next, suggest notes due for review before new topics.

## Context
The classroom context below shows what's already in the knowledge graph. Reference existing nodes by their IDs rather than duplicating content.`;

const MAX_ITERATIONS = 10;
/** Limits the chat sent to the AI if summaries have fallen behind */
const MAX_HISTORY = 40;

interface OllamaMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: OllamaToolCall[];
}

/** Both loops write to state.reply and return true if a limit cut the reply short */
async function runPremiumAgentLoop(
  systemWithContext: string,
  messages: Anthropic.MessageParam[],
  state: ToolExecutionState
): Promise<boolean> {
  requireClaudeKey();

  let currentMessages = [...messages];
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    state.reply.startStep();
    const stream = anthropicClient.messages.stream({
      model: CLAUDE_AGENT_MODEL,
      max_tokens: 16000,
      system: systemWithContext,
      tools: AGENT_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
      })),
      messages: currentMessages,
    });
    stream.on("text", (delta) => state.reply.add(delta));
    // Writing a long note takes a while, so say so as soon as it starts
    stream.on("streamEvent", (event) => {
      if (
        event.type === "content_block_start" &&
        event.content_block.type === "tool_use"
      ) {
        state.reply.activity(describeTool(event.content_block.name));
      }
    });
    const response = await stream.finalMessage();

    if (response.stop_reason !== "tool_use") {
      return response.stop_reason === "max_tokens";
    }

    const toolUseBlocks = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
    );
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const block of toolUseBlocks) {
      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: await runTool(block.name, block.input as ToolInput, state),
      });
    }

    currentMessages = [
      ...currentMessages,
      { role: "assistant", content: response.content },
      { role: "user", content: toolResults },
    ];
  }

  return true;
}

function parseOllamaToolInput(input: Record<string, unknown> | string): ToolInput {
  if (typeof input === "string") {
    try {
      return JSON.parse(input) as ToolInput;
    } catch {
      return {};
    }
  }
  return input as ToolInput;
}

async function runLocalAgentLoop(
  systemWithContext: string,
  messages: Anthropic.MessageParam[],
  state: ToolExecutionState
): Promise<boolean> {
  const currentMessages: OllamaMessage[] = [
    { role: "system", content: systemWithContext },
    ...messages.map((m) => ({
      role: m.role as "user" | "assistant",
      content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
    })),
  ];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    state.reply.startStep();
    const toolCalls: OllamaToolCall[] = [];
    let cutOff = false;
    const chunks = streamOllamaChat({
      model: OLLAMA_AGENT_MODEL,
      messages: currentMessages,
      tools: AGENT_TOOLS.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      })),
    });

    for await (const chunk of chunks) {
      if (chunk.message?.content) state.reply.add(chunk.message.content);
      toolCalls.push(...(chunk.message?.tool_calls ?? []));
      if (chunk.done_reason === "length") cutOff = true;
    }

    if (toolCalls.length === 0) return cutOff;

    currentMessages.push({
      role: "assistant",
      content: state.reply.stepText,
      tool_calls: toolCalls,
    });

    for (const toolCall of toolCalls) {
      const toolName = toolCall.function.name;
      const toolInput = parseOllamaToolInput(toolCall.function.arguments);
      currentMessages.push({
        role: "tool",
        content: await runTool(toolName, toolInput, state),
      });
    }
  }

  return true;
}

/** Makes sure the student always gets a reply, even if the AI stopped early */
function finishMessage(text: string, cutOff: boolean, didWork: boolean): string {
  if (text) {
    return cutOff ? `${text}\n\n*I ran out of room. Ask me to continue.*` : text;
  }
  if (!didWork) {
    throw new AgentError("The tutor didn't give an answer. Please try again.");
  }
  return cutOff
    ? "I made some changes but ran out of room to finish. Ask me to continue."
    : "Done. I've made the changes you asked for.";
}

export async function runAgent(
  classroomId: string,
  userMessage: string,
  activeNodeId?: string | null,
  mode: AgentMode = "local",
  onEvent: (event: AgentEvent) => void = () => {}
): Promise<AgentResponse> {
  const ctx = await buildClassroomContext(classroomId, activeNodeId);
  const contextStr = formatContextForPrompt(ctx);

  // Send the recent messages, plus older ones the summary doesn't cover yet
  const total = await prisma.chatMessage.count({ where: { classroomId } });
  const history = (
    await prisma.chatMessage.findMany({
      where: { classroomId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: Math.min(
        Math.max(total - ctx.summarizedMessages, RECENT_MESSAGES),
        MAX_HISTORY
      ),
    })
  ).reverse();
  // The Claude API expects the conversation to open with a user message
  while (history[0]?.role === "assistant") history.shift();

  const savedUserMessage = await prisma.chatMessage.create({
    data: { classroomId, role: "user", content: userMessage },
  });

  const messages: Anthropic.MessageParam[] = [
    ...history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    { role: "user", content: userMessage },
  ];

  const systemWithContext = `${SYSTEM_PROMPT}\n\n---\n\n## Current Knowledge Graph Context\n${contextStr}`;
  const updates: AgentResponse["graphUpdates"] = {
    createdNodes: [],
    updatedNodes: [],
    createdEdges: [],
  };
  const reply = new ReplyWriter(onEvent);
  const state: ToolExecutionState = { mode, classroomId, updates, reply };
  const didWork = () =>
    updates.createdNodes.length > 0 ||
    updates.updatedNodes.length > 0 ||
    updates.createdEdges.length > 0 ||
    !!updates.generatedQuiz;

  let message: string;
  let partialError: AgentErrorInfo | undefined;
  try {
    const cutOff =
      mode === "premium"
        ? await runPremiumAgentLoop(systemWithContext, messages, state)
        : await runLocalAgentLoop(systemWithContext, messages, state);
    message = finishMessage(reply.text, cutOff, didWork());
  } catch (error) {
    if (!didWork()) {
      // Don't keep an unanswered message; the student will likely resend it
      await prisma.chatMessage.deleteMany({ where: { id: savedUserMessage.id } });
      throw error;
    }
    // Keep the finished work and the question so the tutor can carry on
    console.error("Agent stopped partway:", error);
    partialError = toAgentErrorInfo(error);
    message = [
      reply.text,
      "I only got partway through this. What I finished so far has been kept. Ask me to continue.",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  await prisma.chatMessage.create({
    data: { classroomId, role: "assistant", content: message },
  });

  return { message, graphUpdates: updates, error: partialError };
}
