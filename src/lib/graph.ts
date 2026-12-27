import type { GraphData, KnowledgeEdge, KnowledgeNode } from "@/types";

/**
 * Builds the data for the map. Notes already on it stay where they are.
 * Links always start out as plain IDs, because the map swaps them for the
 * node objects it was given, and those are replaced here.
 */
export function buildGraphData(
  nodes: KnowledgeNode[],
  edges: KnowledgeEdge[],
  previous?: GraphData
): GraphData {
  const placed = new Map(previous?.nodes.map((n) => [n.id, n]));
  return {
    nodes: nodes.map((n) => {
      const old = placed.get(n.id);
      return {
        id: n.id,
        title: n.title,
        nodeType: n.nodeType,
        content: n.content,
        isRoot: n.isRoot,
        x: old?.x ?? (n.posX || undefined),
        y: old?.y ?? (n.posY || undefined),
        z: old?.z ?? (n.posZ || undefined),
      };
    }),
    links: edges.map((e) => ({
      id: e.id,
      source: e.sourceId,
      target: e.targetId,
      label: e.label,
    })),
  };
}
