"use client";

import React, { useImperativeHandle, useRef, useState, type Ref } from "react";
import {
  X,
  Edit3,
  Check,
  Brain,
  Link2,
  ChevronRight,
  Tag,
  Trash2,
  Loader2,
} from "lucide-react";
import Markdown from "./Markdown";
import { LEVEL_COLORS, LEVEL_LABELS } from "./knowledge";
import { daysAgo, type NodeProgress } from "@/lib/progress";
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
  onDelete: (nodeId: string) => Promise<void>;
  /** All notes, so links in the text can open them */
  nodes: KnowledgeNode[];
  onOpenNode: (nodeId: string) => void;
  connectedNodes: KnowledgeNode[];
  progress: NodeProgress;
  isQuizLoading: boolean;
}

function describeProgress({ lastScore, lastQuizAt, reviewAt, isDue }: NodeProgress) {
  if (!lastQuizAt || !reviewAt) return "Take a quiz to see how well you know it";
  const quizzed = `Last quiz ${Math.round(lastScore! * 100)}%, ${daysAgo(lastQuizAt)}`;
  if (isDue) return `${quizzed}. Time to review`;
  return `${quizzed}. Review on ${reviewAt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

export default function NodePanel({
  ref,
  node,
  onClose,
  onUpdate,
  onUseCurrent,
  onGenerateQuiz,
  onDelete,
  nodes,
  onOpenNode,
  connectedNodes,
  progress,
  isQuizLoading,
}: NodePanelProps) {
  const [showAllConnected, setShowAllConnected] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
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

  const handleDelete = async () => {
    if (!confirm(`Delete "${node.title}" and its links? This cannot be undone.`)) return;
    setIsDeleting(true);
    try {
      await onDelete(node.id);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUseCurrent = () => {
    if (!conflict) return;
    onUseCurrent(conflict);
    stopEditing();
  };

  return (
    <div className="flex flex-col h-full bg-bg-secondary md:border-l border-border animate-fade-in">
      {/* Header */}
      <div
        className="flex items-start justify-between p-4 border-b border-border"
        style={{ borderTopColor: color, borderTopWidth: 2 }}
      >
        <div className="flex-1 min-w-0 mr-2">
          {isEditing ? (
            <input
              className="w-full bg-bg-tertiary border border-border rounded px-2 py-1 text-text-primary font-semibold text-base md:text-sm focus:outline-none focus:border-accent-blue"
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
                onClick={handleDelete}
                disabled={isDeleting}
                className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary hover:text-accent-red disabled:opacity-40 transition-colors"
                title="Delete note"
              >
                <Trash2 size={14} />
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
              <Markdown>{conflict.content}</Markdown>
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
      <div className="flex-1 min-h-0 overflow-y-auto">
        {isEditing ? (
          <textarea
            className="w-full h-full bg-bg-secondary text-text-primary text-base md:text-sm font-mono p-4 resize-none focus:outline-none"
            value={editContent}
            disabled={isSaving}
            onChange={(e) => setEditContent(e.target.value)}
            placeholder="Write markdown content..."
          />
        ) : (
          <div className="p-4 prose-node">
            <Markdown nodes={nodes} onOpenNode={onOpenNode}>
              {node.content}
            </Markdown>
          </div>
        )}
      </div>

      {/* Connected nodes */}
      {connectedNodes.length > 0 && !isEditing && (
        <div className="border-t border-border p-3 max-h-40 overflow-y-auto shrink-0">
          <div className="flex items-center gap-1.5 mb-2">
            <Link2 size={12} className="text-text-secondary" />
            <span className="text-xs text-text-secondary font-medium">
              Connected ({connectedNodes.length})
            </span>
          </div>
          <div className="flex flex-col gap-1">
            {(showAllConnected ? connectedNodes : connectedNodes.slice(0, 5)).map((n) => (
              <button
                key={n.id}
                onClick={() => onOpenNode(n.id)}
                title="Open this note"
                className="flex items-center gap-1 text-xs text-text-secondary hover:text-accent-blue text-left py-0.5 transition-colors"
              >
                <ChevronRight size={10} className="shrink-0" />
                <span className="truncate">{n.title}</span>
              </button>
            ))}
            {connectedNodes.length > 5 && !showAllConnected && (
              <button
                onClick={() => setShowAllConnected(true)}
                className="text-xs text-text-secondary hover:text-text-primary ml-3 text-left"
              >
                +{connectedNodes.length - 5} more
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick action */}
      {!isEditing && (
        <div className="border-t border-border p-3 shrink-0">
          <div className="flex items-start gap-2 mb-2 text-xs">
            <span
              className="w-2 h-2 rounded-full mt-1 shrink-0"
              style={{ backgroundColor: LEVEL_COLORS[progress.level] }}
            />
            <p className="text-text-secondary">
              <span className="text-text-primary">{LEVEL_LABELS[progress.level]}</span>
              <br />
              {describeProgress(progress)}
            </p>
          </div>
          <button
            onClick={() => onGenerateQuiz(node.id)}
            disabled={isQuizLoading}
            className={clsx(
              "w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-medium transition-colors",
              "bg-accent-cyan/10 text-accent-cyan hover:bg-accent-cyan/20 border border-accent-cyan/30 disabled:opacity-50"
            )}
          >
            {isQuizLoading ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Brain size={13} />
            )}
            {isQuizLoading ? "Preparing your quiz..." : "Quiz me on this note"}
          </button>
        </div>
      )}
    </div>
  );
}
