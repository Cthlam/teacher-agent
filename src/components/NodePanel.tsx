"use client";

import React, { useImperativeHandle, useRef, useState, type Ref } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  X,
  Edit3,
  Check,
  Brain,
  Link2,
  ChevronRight,
  Tag,
} from "lucide-react";
import type { KnowledgeNode, NodeSaveResult, NodeType } from "@/types";
import clsx from "clsx";

const NODE_COLORS: Record<NodeType, string> = {
  root: "#ffd700",
  concept: "#4f8ef7",
  example: "#4caf50",
  definition: "#9c27b0",
  summary: "#ff9800",
  deep_dive: "#f44336",
  quiz: "#00bcd4",
};

export interface NodePanelHandle {
  /** Saves any unsaved edits. Resolves to false if the panel must stay open. */
  saveIfEditing: () => Promise<boolean>;
}

interface NodePanelProps {
  ref?: Ref<NodePanelHandle>;
  node: KnowledgeNode;
  onClose: () => void;
  onUpdate: (
    nodeId: string,
    title: string,
    content: string,
    baseUpdatedAt: string
  ) => Promise<NodeSaveResult>;
  /** Called when the student drops their edits for the newer saved version */
  onUseCurrent: (current: KnowledgeNode) => void;
  onGenerateQuiz: (nodeId: string) => void;
  connectedNodeTitles: string[];
}

export default function NodePanel({
  ref,
  node,
  onClose,
  onUpdate,
  onUseCurrent,
  onGenerateQuiz,
  connectedNodeTitles,
}: NodePanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(node.title);
  const [editContent, setEditContent] = useState(node.content);
  const [isSaving, setIsSaving] = useState(false);
  // The version being edited, to detect changes made by the tutor meanwhile
  const [base, setBase] = useState(node);
  const [conflict, setConflict] = useState<KnowledgeNode | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pendingSave = useRef<Promise<boolean> | null>(null);

  const color = NODE_COLORS[node.nodeType as NodeType] ?? NODE_COLORS.concept;

  const handleStartEdit = () => {
    // Start from the latest content; the AI may have updated the node
    setEditTitle(node.title);
    setEditContent(node.content);
    setBase(node);
    setIsEditing(true);
  };

  const stopEditing = () => {
    setIsEditing(false);
    setConflict(null);
    setSaveError(null);
  };

  const save = async (baseUpdatedAt: string): Promise<boolean> => {
    setIsSaving(true);
    setSaveError(null);
    try {
      const result = await onUpdate(node.id, editTitle, editContent, baseUpdatedAt);
      if (result.status === "saved") {
        stopEditing();
        return true;
      }
      if (result.status === "conflict") {
        setConflict(result.current);
      } else {
        setSaveError(result.message);
      }
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  /** Runs one save at a time; callers during a save share its outcome */
  const startSave = (baseUpdatedAt: string): Promise<boolean> => {
    pendingSave.current ??= save(baseUpdatedAt).finally(() => {
      pendingSave.current = null;
    });
    return pendingSave.current;
  };

  const saveIfEditing = async (): Promise<boolean> => {
    if (pendingSave.current) return pendingSave.current;
    if (!isEditing) return true;
    // A conflict needs the student's choice first
    if (conflict) return false;
    if (editTitle === base.title && editContent === base.content) {
      stopEditing();
      return true;
    }
    return startSave(base.updatedAt);
  };

  useImperativeHandle(ref, () => ({ saveIfEditing }));

  const handleUseCurrent = () => {
    if (!conflict) return;
    onUseCurrent(conflict);
    stopEditing();
  };

  return (
    <div className="flex flex-col h-full bg-bg-secondary border-l border-border animate-fade-in">
      {/* Header */}
      <div
        className="flex items-start justify-between p-4 border-b border-border"
        style={{ borderTopColor: color, borderTopWidth: 2 }}
      >
        <div className="flex-1 min-w-0 mr-2">
          {isEditing ? (
            <input
              className="w-full bg-bg-tertiary border border-border rounded px-2 py-1 text-text-primary font-semibold text-sm focus:outline-none focus:border-accent-blue"
              value={editTitle}
              disabled={isSaving}
              onChange={(e) => setEditTitle(e.target.value)}
            />
          ) : (
            <h2 className="text-text-primary font-semibold text-sm leading-snug">
              {node.title}
            </h2>
          )}
          <div className="flex items-center gap-1.5 mt-1">
            <Tag size={10} style={{ color }} />
            <span
              className="text-xs font-medium capitalize"
              style={{ color }}
            >
              {node.nodeType.replace("_", " ")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isEditing ? (
            <>
              <button
                onClick={saveIfEditing}
                disabled={isSaving || !!conflict}
                className="p-1.5 rounded hover:bg-bg-tertiary text-accent-green disabled:opacity-40 transition-colors"
                title="Save"
              >
                <Check size={14} />
              </button>
              <button
                onClick={stopEditing}
                disabled={isSaving}
                className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary transition-colors"
                title="Cancel"
              >
                <X size={14} />
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleStartEdit}
                className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary hover:text-text-primary transition-colors"
                title="Edit node"
              >
                <Edit3 size={14} />
              </button>
              <button
                onClick={() => onGenerateQuiz(node.id)}
                className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary hover:text-accent-cyan transition-colors"
                title="Generate quiz"
              >
                <Brain size={14} />
              </button>
              <button
                onClick={onClose}
                className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary transition-colors"
                title="Close"
              >
                <X size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Save problems */}
      {saveError && (
        <p
          role="alert"
          className="px-4 py-2 border-b border-accent-red/30 bg-accent-red/10 text-accent-red text-xs"
        >
          {saveError}
        </p>
      )}
      {conflict && (
        <div
          role="alert"
          className="px-4 py-3 border-b border-accent-orange/30 bg-accent-orange/10 text-xs text-text-primary"
        >
          <p className="mb-2">
            This note changed while you were editing it, probably by the tutor.
            Which version do you want to keep?
          </p>
          <details className="mb-2">
            <summary className="cursor-pointer text-text-secondary">
              See the other version
            </summary>
            <div className="mt-2 max-h-48 overflow-y-auto border border-border rounded p-2 prose-node">
              <p className="font-semibold">{conflict.title}</p>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {conflict.content}
              </ReactMarkdown>
            </div>
          </details>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setConflict(null);
                // If this save fails, later ones must still build on this version
                setBase(conflict);
                startSave(conflict.updatedAt);
              }}
              className="flex-1 py-1.5 rounded border border-border hover:border-border-light transition-colors"
            >
              Keep mine
            </button>
            <button
              onClick={handleUseCurrent}
              className="flex-1 py-1.5 rounded border border-border hover:border-border-light transition-colors"
            >
              Use the other
            </button>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {isEditing ? (
          <textarea
            className="w-full h-full bg-bg-secondary text-text-primary text-sm font-mono p-4 resize-none focus:outline-none"
            value={editContent}
            disabled={isSaving}
            onChange={(e) => setEditContent(e.target.value)}
            placeholder="Write markdown content..."
          />
        ) : (
          <div className="p-4 prose-node">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {node.content}
            </ReactMarkdown>
          </div>
        )}
      </div>

      {/* Connected nodes */}
      {connectedNodeTitles.length > 0 && !isEditing && (
        <div className="border-t border-border p-3">
          <div className="flex items-center gap-1.5 mb-2">
            <Link2 size={12} className="text-text-secondary" />
            <span className="text-xs text-text-secondary font-medium">
              Connected ({connectedNodeTitles.length})
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {connectedNodeTitles.slice(0, 5).map((title, i) => (
              <div
                key={i}
                className="flex items-center gap-1 text-xs text-text-muted"
              >
                <ChevronRight size={10} />
                <span className="truncate">{title}</span>
              </div>
            ))}
            {connectedNodeTitles.length > 5 && (
              <span className="text-xs text-text-muted ml-3">
                +{connectedNodeTitles.length - 5} more
              </span>
            )}
          </div>
        </div>
      )}

      {/* Quick action */}
      {!isEditing && (
        <div className="border-t border-border p-3">
          <button
            onClick={() => onGenerateQuiz(node.id)}
            className={clsx(
              "w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-medium transition-colors",
              "bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 border border-accent-cyan/30"
            )}
          >
            <Brain size={13} />
            Generate Quiz for this Node
          </button>
        </div>
      )}
    </div>
  );
}
