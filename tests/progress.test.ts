import { expect, it } from "vitest";
import { suggestNext, trackProgress } from "@/lib/progress";

const now = new Date("2026-06-30T12:00:00Z");
/** Quizzes on note "a": [days ago, percent] */
const track = (...quizzes: [number, number][]) =>
  trackProgress(
    [{ id: "a" }],
    quizzes.map(([days, percent], i) => ({
      id: `${i}`,
      nodeId: "a",
      correctCount: percent,
      questionCount: 100,
      completedAt: new Date(now.getTime() - days * 86_400_000).toISOString(),
    })),
    now
  ).get("a")!;
const reviewInDays = (p: ReturnType<typeof track>) =>
  Math.round((p.reviewAt!.getTime() - now.getTime()) / 86_400_000);

it.each([
  ["unchecked", []],
  ["learning", [[0, 40]]],
  ["familiar", [[0, 60]]],
  ["known", [[0, 80]]],
  ["known", [[5, 80], [0, 80]]],
  // The latest quiz counts most
  ["familiar", [[5, 0], [0, 100]]],
  ["learning", [[5, 100], [0, 20]]],
] as [string, [number, number][]][])("is %s after %j", (level, quizzes) => {
  expect(track(...quizzes).level).toBe(level);
});

it("spaces reviews out as the student keeps doing well", () => {
  expect(reviewInDays(track([0, 100]))).toBe(3);
  expect(reviewInDays(track([3, 100], [0, 100]))).toBe(7);
  expect(reviewInDays(track([10, 100], [7, 100], [0, 100]))).toBe(16);
  // Cramming in one day counts once
  expect(reviewInDays(track([0.2, 100], [0.1, 100], [0, 100]))).toBe(3);
  // A slip starts over
  expect(reviewInDays(track([10, 100], [3, 60], [0, 100]))).toBe(3);
});

it("asks for a review when time is up, or right away when weak", () => {
  expect(track([2, 100]).isDue).toBe(false);
  expect(track([4, 100]).isDue).toBe(true);
  expect(track([4, 100]).level).toBe("known");
  expect(track([0, 30]).isDue).toBe(true);
});

it("suggests weak notes, then overdue ones, then the best connected unquizzed ones", () => {
  const nodes = ["lone", "hub", "fresh", "overdue", "weak"].map((id) => ({
    id,
    title: id,
    createdAt: "2026-01-01",
  }));
  const quiz = (nodeId: string, days: number, correctCount: number) => ({
    id: nodeId,
    nodeId,
    correctCount,
    questionCount: 10,
    completedAt: new Date(now.getTime() - days * 86_400_000).toISOString(),
  });
  const results = [quiz("fresh", 0, 10), quiz("overdue", 9, 10), quiz("weak", 0, 2)];
  const edges = [{ sourceId: "hub", targetId: "weak" }];
  const list = suggestNext(nodes, edges, trackProgress(nodes, results, now), now);
  expect(list.map((s) => `${s.nodeId}: ${s.reason}`)).toEqual([
    "weak: Scored 20% last time",
    "overdue: Last quizzed 9 days ago",
    "hub: Not quizzed yet",
    "lone: Not quizzed yet",
  ]);
});
