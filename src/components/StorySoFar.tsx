import React from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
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
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) =>
          url.startsWith("note:") ? url : defaultUrlTransform(url)
        }
        components={{
          a: ({ href, children }) => {
            const node = nodes.find((n) => `note:${n.id}` === href);
            // Deleted notes keep their name but can't be opened
            if (!node) return <span>{children}</span>;
            return (
              <button
                onClick={() => onOpenNode(node.id)}
                className="text-accent-blue text-left hover:underline"
                title="Open this note"
              >
                {node.title}
              </button>
            );
          },
        }}
      >
        {summary}
      </ReactMarkdown>
    </div>
  );
}
