import type { KnowledgeEdge, QuizResult } from "@/types";

/** Works out how well the student knows each note from their quiz results */

export type KnowledgeLevel = "unchecked" | "learning" | "familiar" | "known";

export interface NodeProgress {
  level: KnowledgeLevel;
  /** 0 to 1, or null before the first quiz */
  score: number | null;
  lastScore: number | null;
  lastQuizAt: Date | null;
  reviewAt: Date | null;
  isDue: boolean;
}

export interface Suggestion {
  nodeId: string;
  title: string;
  kind: "review" | "check";
  reason: string;
}

const KNOWN = 0.8;
const FAMILIAR = 0.6;
/** The newest quiz counts most, but one bad day doesn't erase the past */
const NEWEST_WEIGHT = 0.7;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Days until the next review, after 1, 2, 3... good quizzes in a row */
const REVIEW_DAYS = [3, 7, 16, 35, 70];
const FAMILIAR_REVIEW_DAYS = 2;
/** Good quizzes closer together than this count once, so cramming doesn't postpone reviews */
const MIN_SPACING = 20 * HOUR;

export const UNCHECKED: NodeProgress = {
  level: "unchecked",
  score: null,
  lastScore: null,
  lastQuizAt: null,
  reviewAt: null,
  isDue: false,
};

function progressFrom(results: QuizResult[], now: Date): NodeProgress {
  let score: number | null = null;
  let lastScore = 0;
  let streak = 0;
  let lastCounted = -Infinity;
  let last = 0;

  for (const r of results) {
    lastScore = r.correctCount / r.questionCount;
    last = new Date(r.completedAt).getTime();
    score =
      score === null
        ? lastScore
        : score * (1 - NEWEST_WEIGHT) + lastScore * NEWEST_WEIGHT;
    if (lastScore < KNOWN) {
      streak = 0;
      lastCounted = -Infinity;
    } else if (last - lastCounted >= MIN_SPACING) {
      streak++;
      lastCounted = last;
    }
  }
  if (score === null) return UNCHECKED;

  score = Math.round(score * 100) / 100;
  const level: KnowledgeLevel =
    score >= KNOWN ? "known" : score >= FAMILIAR ? "familiar" : "learning";
  const days =
    level === "learning"
      ? 0
      : level === "known" && streak > 0
        ? REVIEW_DAYS[Math.min(streak, REVIEW_DAYS.length) - 1]
        : FAMILIAR_REVIEW_DAYS;
  const reviewAt = new Date(last + days * DAY);
  return {
    level,
    score,
    lastScore,
    lastQuizAt: new Date(last),
    reviewAt,
    isDue: reviewAt <= now,
  };
}

/** Progress for every given note, including ones never quizzed */
export function trackProgress(
  nodes: { id: string }[],
  results: QuizResult[],
  now = new Date()
): Map<string, NodeProgress> {
  const byNode = new Map<string, QuizResult[]>();
  for (const r of results) {
    if (!r.nodeId || !(r.questionCount > 0)) continue;
    byNode.set(r.nodeId, [...(byNode.get(r.nodeId) ?? []), r]);
  }
  return new Map(
    nodes.map((n) => {
      const own = (byNode.get(n.id) ?? []).sort(
        (a, b) =>
          new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime()
      );
      return [n.id, progressFrom(own, now)];
    })
  );
}

/** What to do next: weak and overdue notes first, then notes never quizzed */
export function suggestNext(
  nodes: { id: string; title: string; createdAt: string }[],
  edges: Pick<KnowledgeEdge, "sourceId" | "targetId">[],
  progress: Map<string, NodeProgress>,
  now = new Date()
): Suggestion[] {
  const of = (id: string) => progress.get(id) ?? UNCHECKED;

  const reviews = nodes
    .filter((n) => of(n.id).isDue)
    .sort(
      (a, b) =>
        of(a.id).score! - of(b.id).score! ||
        of(a.id).reviewAt!.getTime() - of(b.id).reviewAt!.getTime()
    )
    .map((n): Suggestion => {
      const { level, lastScore, lastQuizAt } = of(n.id);
      return {
        nodeId: n.id,
        title: n.title,
        kind: "review",
        reason:
          level === "learning"
            ? `Scored ${Math.round(lastScore! * 100)}% last time`
            : `Last quizzed ${daysAgo(lastQuizAt!, now)}`,
      };
    });

  // Notes that others build on come first
  const links = (id: string) =>
    edges.filter((e) => e.sourceId === id || e.targetId === id).length;
  const checks = nodes
    .filter((n) => of(n.id).level === "unchecked")
    .sort(
      (a, b) =>
        links(b.id) - links(a.id) ||
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    )
    .map((n): Suggestion => ({
      nodeId: n.id,
      title: n.title,
      kind: "check",
      reason: "Not quizzed yet",
    }));

  return [...reviews, ...checks];
}

export function daysAgo(date: Date, now = new Date()): string {
  const days = Math.floor((now.getTime() - date.getTime()) / DAY);
  if (days < 1) return "today";
  return days === 1 ? "yesterday" : `${days} days ago`;
}
