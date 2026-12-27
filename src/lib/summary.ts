import type { AgentMode } from "@/types";
import { AgentError } from "./agent-error";
import { completeText } from "./ai";
import { prisma } from "./db";

/** The latest messages always reach the tutor word for word */
export const RECENT_MESSAGES = 20;
/** How many older messages must pile up before they're summarized */
const BATCH_SIZE = 10;
/** Long classrooms catch up over several replies */
const MAX_BATCH = 40;
const MAX_MESSAGE_LENGTH = 2000;

interface NoteRef {
  id: string;
  title: string;
}

const NOTE_LINK = /\[((?:\\.|[^\\\]])*)\]\(note:([^)\s]+)\)/g;

/** Turns stored links into the short [[N1]] references the AI works with */
function linksToRefs(summary: string, notes: NoteRef[]): string {
  return summary.replace(NOTE_LINK, (_link, title: string, id: string) => {
    const index = notes.findIndex((n) => n.id === id);
    // A deleted note keeps its name but is no longer a reference
    return index >= 0 ? `[[N${index + 1}]]` : title.replace(/\\(.)/g, "$1");
  });
}

/** Turns the AI's [[N1]] references into links; unknown ones become plain text */
export function refsToLinks(text: string, notes: NoteRef[]): string {
  return text.replace(/\[\[([^[\]]+)\]\]/g, (_ref, inner: string) => {
    const label = inner.trim();
    const number = label.match(/^N(\d+)\b/i)?.[1];
    const note =
      (number && notes[Number(number) - 1]) ||
      notes.find((n) => n.title.toLowerCase() === label.toLowerCase());
    if (!note) return number ? "" : label;
    return `[${note.title.replace(/[\\[\]]/g, "\\$&")}](note:${note.id})`;
  });
}

function buildPrompt(
  previous: string | null,
  chat: string,
  notes: NoteRef[]
): string {
  return `You keep the "Story so far" for a student's learning session. The student and their tutor both use it to find their way back, so it must stay short and point to the student's notes.

Update the story with the new messages below.

Rules:
- At most 200 words, as a short markdown bullet list in the order things happened
- Cover what was explored, what the student found hard or decided, and questions still open
- When a point is covered by a note, refer to it by number, exactly like [[N1]]. The number is replaced by the note's title, so don't write the title yourself
- Only use numbers from the list of notes
- Keep what still matters from the current story and shorten older parts
- Write in the language the student uses
- Reply with the story only, without a heading

## Notes
${notes.map((n, i) => `N${i + 1}: ${n.title}`).join("\n") || "(none yet)"}

## Current story
${previous || "(nothing yet)"}

## New messages
${chat}`;
}

/**
 * Folds older messages into the classroom's summary once enough have piled up.
 * Progress is saved only on success, so a failure is retried next time.
 */
export async function updateSummary(
  classroomId: string,
  mode: AgentMode
): Promise<string | null> {
  const classroom = await prisma.classroom.findUniqueOrThrow({
    where: { id: classroomId },
    select: {
      summary: true,
      summarizedMessages: true,
      nodes: {
        select: { id: true, title: true },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { messages: true } },
    },
  });
  const { summary, summarizedMessages, nodes } = classroom;

  const waiting =
    classroom._count.messages - RECENT_MESSAGES - summarizedMessages;
  if (waiting < BATCH_SIZE) return summary;

  const batch = await prisma.chatMessage.findMany({
    where: { classroomId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    skip: summarizedMessages,
    take: Math.min(waiting, MAX_BATCH),
  });
  const chat = batch
    .map(
      (m) =>
        `${m.role === "user" ? "Student" : "Tutor"}: ${m.content.slice(0, MAX_MESSAGE_LENGTH)}`
    )
    .join("\n\n");

  const { text, cutOff } = await completeText(
    buildPrompt(summary && linksToRefs(summary, nodes), chat, nodes),
    mode
  );
  // Some local models include their reasoning in the reply
  const story = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (cutOff || !story) {
    throw new AgentError("The AI didn't return a complete summary.");
  }

  const updated = refsToLinks(story, nodes);
  // If another tab got there first, keep its version
  const { count } = await prisma.classroom.updateMany({
    where: { id: classroomId, summarizedMessages },
    data: {
      summary: updated,
      summarizedMessages: summarizedMessages + batch.length,
    },
  });
  if (count > 0) return updated;
  const current = await prisma.classroom.findUnique({
    where: { id: classroomId },
    select: { summary: true },
  });
  return current?.summary ?? null;
}
