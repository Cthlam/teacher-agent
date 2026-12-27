"use client";

import React, { memo } from "react";
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
} from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { normalizeMath } from "@/lib/math";
import type { KnowledgeNode } from "@/types";

interface MarkdownProps {
  children: string;
  /** With these, links like [Title](note:<id>) open notes */
  nodes?: KnowledgeNode[];
  onOpenNode?: (nodeId: string) => void;
  /** For short text inside a line or button, such as quiz answers */
  inline?: boolean;
}

/** Keeps answers like "1. " or "# " from turning into lists or headings */
const escapeBlocks = (text: string) =>
  text
    .replace(/^(\s*\d+)([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*)([-+*](?=\s|$)|#{1,6}(?=\s|$)|>)/, "$1\\$2");

/** Shows text from the tutor or a note, with math, colored code and links */
function Markdown({ children, nodes, onOpenNode, inline }: MarkdownProps) {
  const components: Components = {
    a: ({ href, children: label }) => {
      if (!href?.startsWith("note:")) {
        return (
          // A new tab, so an edit or running quiz isn't lost
          <a href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        );
      }
      const node = nodes?.find((n) => `note:${n.id}` === href);
      // Deleted notes keep their name but can't be opened
      if (!node || !onOpenNode) return <span>{label}</span>;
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
    ...(inline && { p: ({ children: text }) => <>{text}</> }),
  };

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
      rehypePlugins={[
        [rehypeKatex, { errorColor: "#8b949e" }],
        rehypeHighlight,
      ]}
      urlTransform={(url) =>
        url.startsWith("note:") ? url : defaultUrlTransform(url)
      }
      components={components}
    >
      {normalizeMath(inline ? escapeBlocks(children) : children)}
    </ReactMarkdown>
  );
}

export default memo(Markdown);
