"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
  use,
} from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  Box,
  Maximize2,
  BookOpen,
  MessageSquare,
  Loader2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  X,
} from "lucide-react";
import clsx from "clsx";
import NodePanel, { type NodePanelHandle } from "@/components/NodePanel";
import ChatPanel from "@/components/ChatPanel";
import QuizModal from "@/components/QuizModal";
import type {
  AgentErrorInfo,
  AgentMode,
  Classroom,
  GraphData,
  GraphNode,
  KnowledgeNode,
  KnowledgeEdge,
  ChatMessage,
  AgentResponse,
  NodeSaveResult,
  Quiz,
} from "@/types";

// Dynamic import for MindMap (uses browser APIs)
const MindMap = dynamic(() => import("@/components/MindMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-bg flex items-center justify-center">
      <Loader2 size={24} className="text-text-muted animate-spin" />
    </div>
  ),
});

/** Carries the API's error message and technical details to the banner */
class AgentRequestError extends Error {
  constructor(readonly info: AgentErrorInfo) {
    super(info.message);
  }
}

function buildGraphData(
  nodes: KnowledgeNode[],
  edges: KnowledgeEdge[]
): GraphData {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      title: n.title,
      nodeType: n.nodeType as GraphNode["nodeType"],
      content: n.content,
      isRoot: n.isRoot,
      x: n.posX || undefined,
      y: n.posY || undefined,
      z: n.posZ || undefined,
    })),
    links: edges.map((e) => ({
      id: e.id,
      source: e.sourceId,
      target: e.targetId,
      label: e.label,
    })),
  };
}

export default function ClassroomPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();

  const [classroom, setClassroom] = useState<Classroom | null>(null);
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], links: [] });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isAgentLoading, setIsAgentLoading] = useState(false);
  const [lastResponse, setLastResponse] = useState<AgentResponse | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [newNodeIds, setNewNodeIds] = useState<Set<string>>(new Set());
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const [nodePanelVisible, setNodePanelVisible] = useState(false);
  const [agentError, setAgentError] = useState<AgentErrorInfo | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [agentMode, setAgentMode] = useState<AgentMode>("local");
  const [mapFocus, setMapFocus] = useState<{ nodeId: string } | null>(null);
  const nodePanelRef = useRef<NodePanelHandle>(null);

  // Load classroom data
  useEffect(() => {
    fetchClassroom();
  }, [id]);

  const applyClassroom = (data: Classroom & { messages: ChatMessage[] }) => {
    setClassroom(data);
    setGraphData(buildGraphData(data.nodes, data.edges));
    setChatMessages(data.messages);
  };

  const fetchClassroom = async () => {
    try {
      const res = await fetch(`/api/classrooms/${id}`);
      if (!res.ok) {
        router.push("/");
        return;
      }
      applyClassroom(await res.json());
    } finally {
      setPageLoading(false);
    }
  };

  /** Saves the open note first. False means it couldn't, so stay on it. */
  const canLeaveNode = async () =>
    (await nodePanelRef.current?.saveIfEditing()) ?? true;

  /** Reloads after the tutor's changes, without ever leaving the page */
  const refreshClassroom = async () => {
    try {
      const res = await fetch(`/api/classrooms/${id}`);
      if (!res.ok) throw new Error(`Refresh failed: ${res.status}`);
      applyClassroom(await res.json());
    } catch (err) {
      setAgentError({
        message: "Couldn't show the latest changes. Reload the page to see them.",
        details: String(err),
      });
    }
  };

  const selectNode = useCallback(
    async (nodeId: string) => {
      if (nodeId === selectedNodeId) return true;
      if (!(await canLeaveNode())) return false;
      setSelectedNodeId(nodeId);
      setNodePanelVisible(true);
      return true;
    },
    [selectedNodeId]
  );

  const handleNodeClick = useCallback(
    (node: GraphNode) => void selectNode(node.id),
    [selectNode]
  );

  /** Opens a note from the story and shows where it sits on the map */
  const handleOpenNode = async (nodeId: string) => {
    if (await selectNode(nodeId)) setMapFocus({ nodeId });
  };

  const handleCloseNodePanel = useCallback(async () => {
    if (!(await canLeaveNode())) return;
    setNodePanelVisible(false);
    setSelectedNodeId(null);
  }, []);

  const handleBack = async () => {
    if (await canLeaveNode()) router.push("/");
  };

  const selectedNode = classroom?.nodes.find((n) => n.id === selectedNodeId);

  const connectedNodeTitles = selectedNode
    ? classroom!.edges
        .filter(
          (e) =>
            e.sourceId === selectedNodeId || e.targetId === selectedNodeId
        )
        .map((e) => {
          const otherId =
            e.sourceId === selectedNodeId ? e.targetId : e.sourceId;
          return classroom!.nodes.find((n) => n.id === otherId)?.title ?? "";
        })
        .filter(Boolean)
    : [];

  const applyNode = (updated: KnowledgeNode) => {
    setClassroom((prev) =>
      prev
        ? {
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.id === updated.id ? { ...n, ...updated } : n
            ),
          }
        : prev
    );
    setGraphData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === updated.id
          ? { ...n, title: updated.title, content: updated.content }
          : n
      ),
    }));
  };

  const handleNodeUpdate = async (
    nodeId: string,
    title: string,
    content: string,
    baseUpdatedAt: string
  ): Promise<NodeSaveResult> => {
    try {
      const res = await fetch(`/api/nodes/${nodeId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, baseUpdatedAt }),
      });
      if (res.ok) {
        applyNode(await res.json());
        return { status: "saved" };
      }
      if (res.status === 409) {
        return { status: "conflict", current: (await res.json()).current };
      }
      if (res.status === 401) {
        return { status: "error", message: (await res.json()).error };
      }
      if (res.status === 404) {
        return {
          status: "error",
          message:
            "This note no longer exists. Copy your text if you need it, then press Cancel.",
        };
      }
    } catch (err) {
      console.error(err);
    }
    return {
      status: "error",
      message: "Your changes couldn't be saved. They're still here, so try again.",
    };
  };

  const requestAgent = async (
    message: string,
    activeNodeId: string | null
  ): Promise<AgentResponse> => {
    const res = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        classroomId: id,
        message,
        activeNodeId,
        mode: agentMode,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.graphUpdates) {
      throw new AgentRequestError({
        message: data?.error || "The tutor couldn't respond. Please try again.",
        details: data?.details,
      });
    }
    return data;
  };

  /** Runs after a reply, so a slow or failed summary never holds up the chat */
  const updateSummary = async () => {
    try {
      const res = await fetch(`/api/classrooms/${id}/summary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: agentMode }),
      });
      if (!res.ok) throw new Error(`Summary failed: ${res.status}`);
      const { summary } = await res.json();
      setClassroom((prev) => (prev ? { ...prev, summary } : prev));
    } catch (err) {
      // Nothing is lost: the next reply triggers another try
      console.warn(err);
    }
  };

  const handleAgentError = (err: unknown) => {
    console.error(err);
    setAgentError(
      err instanceof AgentRequestError
        ? err.info
        : {
            message: "Couldn't reach the app. Check that it's still running.",
            details: String(err),
          }
    );
  };

  const handleGenerateQuiz = async (nodeId: string) => {
    if (isAgentLoading) return;
    setIsAgentLoading(true);
    setAgentError(null);
    try {
      const data = await requestAgent(
        `Generate a quiz for the node with ID: ${nodeId}. Use the generate_quiz tool.`,
        nodeId
      );

      if (data.graphUpdates.generatedQuiz) {
        setActiveQuiz(data.graphUpdates.generatedQuiz);
      } else {
        setAgentError(
          data.error ?? {
            message: "The tutor couldn't create a quiz. Please try again.",
          }
        );
      }

      await refreshClassroom();
      void updateSummary();
    } catch (err) {
      handleAgentError(err);
    } finally {
      setIsAgentLoading(false);
    }
  };

  const handleSendMessage = async (message: string): Promise<boolean> => {
    // Optimistically add user message
    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      classroomId: id,
      role: "user",
      content: message,
      createdAt: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, optimisticMsg]);
    setIsAgentLoading(true);
    setLastResponse(null);
    setAgentError(null);

    try {
      const data = await requestAgent(message, selectedNodeId);
      setLastResponse(data);
      if (data.error) setAgentError(data.error);

      // Update graph with new nodes/edges
      if (
        data.graphUpdates.createdNodes.length > 0 ||
        data.graphUpdates.updatedNodes.length > 0 ||
        data.graphUpdates.createdEdges.length > 0
      ) {
        const newIds = new Set(data.graphUpdates.createdNodes.map((n) => n.id));
        setNewNodeIds(newIds);
        setTimeout(() => setNewNodeIds(new Set()), 5000);

        await refreshClassroom();
      } else {
        // Just update chat messages
        setChatMessages((prev) =>
          prev
            .filter((m) => m.id !== optimisticMsg.id)
            .concat([
              optimisticMsg,
              {
                id: `agent-${Date.now()}`,
                classroomId: id,
                role: "assistant" as const,
                content: data.message,
                createdAt: new Date().toISOString(),
              },
            ])
        );
      }

      if (data.graphUpdates.generatedQuiz) {
        setActiveQuiz(data.graphUpdates.generatedQuiz);
      }
      void updateSummary();
      return true;
    } catch (err) {
      setChatMessages((prev) => prev.filter((m) => m.id !== optimisticMsg.id));
      handleAgentError(err);
      return false;
    } finally {
      setIsAgentLoading(false);
    }
  };

  const handleQuickAction = (prompt: string) => {
    const fullPrompt =
      selectedNode
        ? `${prompt} — focusing on "${selectedNode.title}"`
        : prompt;
    handleSendMessage(fullPrompt);
  };

  if (pageLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-bg">
        <div className="flex items-center gap-3 text-text-secondary">
          <Loader2 size={20} className="animate-spin" />
          <span className="text-sm">Loading classroom...</span>
        </div>
      </div>
    );
  }

  if (!classroom) return null;

  const chatHeight = chatCollapsed ? "40px" : "280px";
  const rightPanelOpen = nodePanelVisible && selectedNode;

  return (
    <div className="h-full flex flex-col bg-bg overflow-hidden">
      {/* Top bar */}
      <header className="h-10 shrink-0 border-b border-border flex items-center gap-3 px-3 bg-bg-secondary">
        <button
          onClick={handleBack}
          title="Back to classrooms"
          className="p-1.5 rounded hover:bg-bg-tertiary text-text-secondary hover:text-text-primary transition-colors"
        >
          <ArrowLeft size={14} />
        </button>

        <div className="h-4 w-px bg-border" />

        <BookOpen size={14} className="text-text-muted" />
        <span className="text-text-secondary text-xs">{classroom.subject}</span>
        <span className="text-border text-xs">/</span>
        <span className="text-text-primary text-xs font-medium truncate max-w-[200px]">
          {classroom.title}
        </span>

        <div className="flex-1" />

        {/* Node count */}
        <span className="text-text-muted text-xs">
          {graphData.nodes.length} nodes
        </span>

        <div className="h-4 w-px bg-border" />

        {/* View mode toggle */}
        <div className="flex items-center gap-0.5 bg-bg-tertiary rounded-md p-0.5">
          <button
            onClick={() => setViewMode("2d")}
            className={clsx(
              "px-2 py-0.5 rounded text-xs transition-colors",
              viewMode === "2d"
                ? "bg-bg-secondary text-text-primary"
                : "text-text-muted hover:text-text-secondary"
            )}
          >
            2D
          </button>
          <button
            onClick={() => setViewMode("3d")}
            className={clsx(
              "flex items-center gap-1 px-2 py-0.5 rounded text-xs transition-colors",
              viewMode === "3d"
                ? "bg-bg-secondary text-text-primary"
                : "text-text-muted hover:text-text-secondary"
            )}
          >
            <Box size={10} />
            3D
          </button>
        </div>

        <div className="h-4 w-px bg-border" />

        <div className="flex items-center gap-0.5 bg-bg-tertiary rounded-md p-0.5">
          <button
            onClick={() => setAgentMode("local")}
            className={clsx(
              "px-2 py-0.5 rounded text-xs transition-colors",
              agentMode === "local"
                ? "bg-bg-secondary text-text-primary"
                : "text-text-muted hover:text-text-secondary"
            )}
            title="Run with your local Ollama model"
          >
            Local
          </button>
          <button
            onClick={() => setAgentMode("premium")}
            className={clsx(
              "px-2 py-0.5 rounded text-xs transition-colors",
              agentMode === "premium"
                ? "bg-bg-secondary text-text-primary"
                : "text-text-muted hover:text-text-secondary"
            )}
            title="Run with premium Claude API model"
          >
            Premium
          </button>
        </div>

        <button
          className="p-1.5 rounded hover:bg-bg-tertiary text-text-muted hover:text-text-secondary transition-colors"
          title="Toggle fullscreen"
          onClick={() => document.documentElement.requestFullscreen?.()}
        >
          <Maximize2 size={13} />
        </button>
      </header>

      {/* Main area */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Left: Mindmap */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Graph area */}
          <div
            className="flex-1 relative overflow-hidden"
            style={{ minHeight: 0 }}
          >
            <MindMap
              graphData={graphData}
              selectedNodeId={selectedNodeId}
              onNodeClick={handleNodeClick}
              viewMode={viewMode}
              newNodeIds={newNodeIds}
              focus={mapFocus}
            />
          </div>

          {/* Agent error */}
          {agentError && (
            <div
              role="alert"
              className="shrink-0 flex items-start gap-2 px-3 py-2 border-t border-accent-red/30 bg-accent-red/10 text-accent-red text-xs"
            >
              <AlertCircle size={14} className="shrink-0 mt-px" />
              <div className="flex-1 min-w-0 break-words max-h-28 overflow-y-auto">
                {agentError.message}
                {agentError.details && (
                  <details className="mt-1 text-text-secondary">
                    <summary className="cursor-pointer">Show details</summary>
                    <p className="mt-1 font-mono">{agentError.details}</p>
                  </details>
                )}
              </div>
              <button
                onClick={() => setAgentError(null)}
                className="shrink-0 hover:text-text-primary transition-colors"
                title="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Chat panel (collapsible) */}
          <div
            className="shrink-0 border-t border-border flex flex-col transition-all duration-300 overflow-hidden"
            style={{ height: chatHeight }}
          >
            {/* Chat toggle bar */}
            <div
              className="h-10 flex items-center justify-between px-3 cursor-pointer hover:bg-bg-secondary/50 transition-colors"
              onClick={() => setChatCollapsed((c) => !c)}
            >
              <div className="flex items-center gap-2">
                <MessageSquare size={13} className="text-text-secondary" />
                <span className="text-xs text-text-secondary font-medium">
                  Chat with AI Tutor
                </span>
                {isAgentLoading && (
                  <Loader2
                    size={11}
                    className="text-accent-blue animate-spin"
                  />
                )}
              </div>
              <button className="text-text-muted hover:text-text-secondary transition-colors">
                {chatCollapsed ? (
                  <ChevronUp size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}
              </button>
            </div>

            {!chatCollapsed && (
              <div className="flex-1 min-h-0 overflow-hidden">
                <ChatPanel
                  summary={classroom.summary}
                  nodes={classroom.nodes}
                  onOpenNode={handleOpenNode}
                  messages={chatMessages}
                  isLoading={isAgentLoading}
                  activeNodeTitle={selectedNode?.title}
                  lastResponse={lastResponse}
                  onSend={handleSendMessage}
                  onQuickAction={handleQuickAction}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Node detail panel */}
        {rightPanelOpen && selectedNode && (
          <div className="w-72 shrink-0 overflow-hidden flex flex-col">
            <NodePanel
              key={selectedNode.id}
              ref={nodePanelRef}
              node={selectedNode}
              onClose={handleCloseNodePanel}
              onUpdate={handleNodeUpdate}
              onUseCurrent={applyNode}
              onGenerateQuiz={handleGenerateQuiz}
              connectedNodeTitles={connectedNodeTitles}
            />
          </div>
        )}
      </div>

      {/* Quiz modal */}
      {activeQuiz && (
        <QuizModal quiz={activeQuiz} onClose={() => setActiveQuiz(null)} />
      )}
    </div>
  );
}
