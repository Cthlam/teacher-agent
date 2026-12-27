import React from "react";
import { Brain, Compass, Loader2, X } from "lucide-react";
import type { Suggestion } from "@/lib/progress";

const MAX_SHOWN = 5;

interface NextUpProps {
  suggestions: Suggestion[];
  /** The note a quiz is being prepared for */
  quizNodeId: string | null;
  isBusy: boolean;
  onOpenNode: (nodeId: string) => void;
  onQuiz: (nodeId: string) => void;
  onSuggestTopic: () => void;
  onClose: () => void;
}

/** What to review, check or learn next */
export default function NextUp({
  suggestions,
  quizNodeId,
  isBusy,
  onOpenNode,
  onQuiz,
  onSuggestTopic,
  onClose,
}: NextUpProps) {
  const shown = suggestions.slice(0, MAX_SHOWN);

  return (
    <section
      aria-label="Next up"
      className="absolute top-3 right-3 z-30 w-72 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] flex flex-col bg-bg-secondary border border-border rounded-xl shadow-2xl animate-fade-in"
    >
      <div className="flex items-center justify-between pl-3 pr-2 py-2 border-b border-border">
        <h2 className="text-text-primary text-xs font-semibold">Next up</h2>
        <button
          onClick={onClose}
          title="Close suggestions"
          className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary transition-colors"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {shown.length === 0 && (
          <p className="px-1 py-2 text-xs text-text-secondary">
            Nothing to review right now. A good time for something new.
          </p>
        )}
        <ul className="space-y-1">
          {shown.map((s) => (
            <li
              key={s.nodeId}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-bg-tertiary/50"
            >
              <button
                onClick={() => onOpenNode(s.nodeId)}
                className="flex-1 min-w-0 text-left"
                title="Open this note"
              >
                <span className="block truncate text-xs text-text-primary">
                  {s.title}
                </span>
                <span
                  className={
                    s.kind === "review"
                      ? "text-[11px] text-accent-orange"
                      : "text-[11px] text-text-secondary"
                  }
                >
                  {s.kind === "review" ? "Review: " : ""}
                  {s.reason}
                </span>
              </button>
              <button
                onClick={() => onQuiz(s.nodeId)}
                disabled={isBusy}
                aria-label={`Quiz me on ${s.title}`}
                className="shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 disabled:opacity-50 transition-colors"
              >
                {quizNodeId === s.nodeId ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Brain size={12} />
                )}
                Quiz
              </button>
            </li>
          ))}
        </ul>
        {suggestions.length > MAX_SHOWN && (
          <p className="px-2 pt-1 text-[11px] text-text-secondary">
            +{suggestions.length - MAX_SHOWN} more after these
          </p>
        )}
      </div>

      <div className="border-t border-border p-2">
        <button
          onClick={onSuggestTopic}
          disabled={isBusy}
          className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs text-accent-blue bg-accent-blue/10 hover:bg-accent-blue/20 disabled:opacity-50 transition-colors"
        >
          <Compass size={13} />
          Suggest a new topic
        </button>
      </div>
    </section>
  );
}
