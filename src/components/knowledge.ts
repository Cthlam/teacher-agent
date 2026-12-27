import type { KnowledgeLevel } from "@/lib/progress";

export const LEVEL_COLORS: Record<KnowledgeLevel, string> = {
  known: "#4caf50",
  familiar: "#ff9800",
  learning: "#f44336",
  unchecked: "#6e7681",
};

export const LEVEL_LABELS: Record<KnowledgeLevel, string> = {
  known: "Know it well",
  familiar: "Getting there",
  learning: "Needs work",
  unchecked: "Not quizzed yet",
};
