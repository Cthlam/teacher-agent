import type { Prisma } from "@prisma/client";
import type { AgentMode, Quiz, QuizQuestion, QuizResult } from "@/types";
import { AgentError } from "./agent-error";
import { completeText } from "./ai";
import { prisma } from "./db";

const MAX_QUESTIONS = 10;

/** The columns of a finished quiz that the page and the tutor work with */
export const QUIZ_RESULT = {
  where: { completedAt: { not: null }, questionCount: { gt: 0 } },
  orderBy: { completedAt: "asc" },
  select: {
    id: true,
    nodeId: true,
    correctCount: true,
    questionCount: true,
    completedAt: true,
  },
} satisfies Prisma.QuizFindManyArgs;

function buildPrompt(
  title: string,
  content: string,
  count: number,
  difficulty: string,
  missed: string[]
): string {
  return `Generate a ${difficulty} multiple-choice quiz with ${count} questions about the following content.

Return ONLY valid JSON (no markdown, no code blocks) in this exact format:
{
  "title": "Quiz title",
  "questions": [
    {
      "question": "Question text?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Why this is correct"
    }
  ]
}

"correctIndex" counts from 0. Vary which option is correct.
${
  missed.length > 0
    ? `\nThe student got these wrong last time. Test the same ideas again, worded differently:\n${missed.map((q) => `- ${q}`).join("\n")}\n`
    : ""
}
Content to quiz about:
Title: ${title}
${content}`;
}

/** Reads the AI's quiz, keeping only questions that can be answered and graded */
export function parseQuiz(
  text: string
): { title: string; questions: QuizQuestion[] } | null {
  const reply = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  let data: { title?: unknown; questions?: unknown };
  try {
    // Some models wrap the JSON in a code block or a sentence
    data = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(data.questions)) return null;

  const questions = data.questions
    .filter(
      (q) =>
        typeof q?.question === "string" &&
        Array.isArray(q.options) &&
        q.options.length >= 2 &&
        Number.isInteger(q.correctIndex) &&
        q.correctIndex >= 0 &&
        q.correctIndex < q.options.length
    )
    .map(
      (q): QuizQuestion => ({
        question: q.question,
        options: q.options.map(String),
        correctIndex: q.correctIndex,
        explanation: typeof q.explanation === "string" ? q.explanation : "",
      })
    );
  if (questions.length === 0) return null;
  return {
    title: typeof data.title === "string" && data.title ? data.title : "Quiz",
    questions,
  };
}

/** The questions the student got wrong in their latest quiz on a note */
export async function missedQuestions(nodeId: string): Promise<string[]> {
  const last = await prisma.quiz.findFirst({
    where: { nodeId, completedAt: { not: null } },
    orderBy: { completedAt: "desc" },
  });
  if (!last?.answers) return [];
  const answers: number[] = JSON.parse(last.answers);
  return (JSON.parse(last.questions) as QuizQuestion[])
    .filter((q, i) => answers[i] !== q.correctIndex)
    .map((q) => q.question);
}

export async function generateQuiz(
  node: { id: string; classroomId: string; title: string; content: string },
  mode: AgentMode,
  { count = 5, difficulty = "medium" }: { count?: number; difficulty?: string } = {}
): Promise<Quiz> {
  const wanted = Math.min(Math.max(Math.round(Number(count)) || 5, 1), MAX_QUESTIONS);
  const { text } = await completeText(
    buildPrompt(
      node.title,
      node.content,
      wanted,
      difficulty,
      await missedQuestions(node.id)
    ),
    mode,
    { json: true }
  );
  const parsed = parseQuiz(text);
  if (!parsed) {
    throw new AgentError(
      "The AI didn't return a usable quiz. Please try again.",
      text.slice(0, 500)
    );
  }

  const quiz = await prisma.quiz.create({
    data: {
      classroomId: node.classroomId,
      nodeId: node.id,
      title: parsed.title,
      questions: JSON.stringify(parsed.questions),
    },
  });
  return {
    id: quiz.id,
    classroomId: quiz.classroomId,
    nodeId: quiz.nodeId,
    title: quiz.title,
    questions: parsed.questions,
    createdAt: quiz.createdAt.toISOString(),
  };
}

/**
 * Grades and saves the first run through a quiz. Later runs return the saved
 * result unchanged, because the student has already seen the answers.
 * Returns null if the answers don't fit the quiz.
 */
export async function saveQuizResult(
  quiz: { id: string; questions: string },
  answers: unknown
): Promise<QuizResult | null> {
  const questions = JSON.parse(quiz.questions) as QuizQuestion[];
  if (
    !Array.isArray(answers) ||
    answers.length !== questions.length ||
    !answers.every(Number.isInteger)
  ) {
    return null;
  }
  await prisma.quiz.updateMany({
    where: { id: quiz.id, completedAt: null },
    data: {
      answers: JSON.stringify(answers),
      correctCount: questions.filter((q, i) => q.correctIndex === answers[i]).length,
      questionCount: questions.length,
      completedAt: new Date(),
    },
  });
  const saved = await prisma.quiz.findUniqueOrThrow({
    where: { id: quiz.id },
    select: QUIZ_RESULT.select,
  });
  return {
    id: saved.id,
    nodeId: saved.nodeId,
    correctCount: saved.correctCount!,
    questionCount: saved.questionCount!,
    completedAt: saved.completedAt!.toISOString(),
  };
}
