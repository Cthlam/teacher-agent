import React from "react";
import Markdown from "./Markdown";
import type { KnowledgeNode } from "@/types";

interface StorySoFarProps {
  summary: string;
  nodes: KnowledgeNode[];
  onOpenNode: (nodeId: string) => void;
}

export default function StorySoFar({
  summary,
  nodes,
  onOpenNode,
}: StorySoFarProps) {
  return (
    <div className="prose-chat">
      <Markdown nodes={nodes} onOpenNode={onOpenNode}>
        {summary}
      </Markdown>
    </div>
  );
}
