"use client";

import React, {
  useCallback,
  useRef,
  useEffect,
  useState,
  useMemo,
} from "react";
import dynamic from "next/dynamic";
import clsx from "clsx";
import { ChevronDown, ChevronUp } from "lucide-react";
import { LEVEL_COLORS, LEVEL_LABELS } from "./knowledge";
import { type KnowledgeLevel, type NodeProgress, UNCHECKED } from "@/lib/progress";
import type { GraphData, GraphNode, GraphLink, NodeType } from "@/types";

// Dynamic imports — use separate sub-packages to avoid bundling the VR
// component (react-force-graph-vr), which references AFRAME at module init.
const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), {
  ssr: false,
});
const ForceGraph3D = dynamic(() => import("react-force-graph-3d"), {
  ssr: false,
});

const NODE_COLORS: Record<NodeType, string> = {
  root: "#ffd700",
  concept: "#4f8ef7",
  example: "#4caf50",
  definition: "#9c27b0",
  summary: "#ff9800",
  deep_dive: "#f44336",
  quiz: "#00bcd4",
};

const NODE_LABELS: Record<NodeType, string> = {
  root: "Root",
  concept: "Concept",
  example: "Example",
  definition: "Definition",
  summary: "Summary",
  deep_dive: "Deep Dive",
  quiz: "Quiz",
};

type ColorMode = "knowledge" | "type";
const COLOR_MODE_KEY = "map-colors";
const DUE_COLOR = "#ffd700";

/** The map shows its tooltips as HTML */
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface MindMapProps {
  graphData: GraphData;
  progress: Map<string, NodeProgress>;
  selectedNodeId: string | null;
  onNodeClick: (node: GraphNode) => void;
  viewMode: "2d" | "3d";
  newNodeIds?: Set<string>;
  /** Centers the map on a node; pass a new object to center again */
  focus?: { nodeId: string } | null;
}

/** The parts of the force-graph ref used here */
interface GraphHandle {
  zoomToFit?: (ms: number, padding: number) => void;
  centerAt?: (x: number, y: number, ms: number) => void;
  cameraPosition?: (
    position: { x: number; y: number; z: number },
    lookAt: { x: number; y: number; z: number },
    ms: number
  ) => void;
}

function LegendRow({
  color,
  label,
  count,
  small,
}: {
  color: string;
  label: string;
  count?: number;
  small?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <div className="w-3 flex justify-center">
        <div
          className={clsx("rounded-full", small ? "w-2 h-2" : "w-3 h-3")}
          style={{ backgroundColor: color }}
        />
      </div>
      <span className="flex-1 text-text-secondary">{label}</span>
      {count !== undefined && <span className="text-text-primary tabular-nums">{count}</span>}
    </div>
  );
}

export default function MindMap({
  graphData,
  progress,
  selectedNodeId,
  onNodeClick,
  viewMode,
  newNodeIds = new Set(),
  focus = null,
}: MindMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<GraphHandle>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [mounted, setMounted] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>("knowledge");
  const [legendOpen, setLegendOpen] = useState(true);
  const ticks = useRef(0);

  useEffect(() => {
    setMounted(true);
    // The legend would cover most of a phone's map
    setLegendOpen(window.innerWidth >= 768);
    if (localStorage.getItem(COLOR_MODE_KEY) === "type") setColorMode("type");
  }, []);

  useEffect(() => {
    ticks.current = 0;
  }, [viewMode]);

  /** Shows the whole map once, after the notes have spread out a little */
  const handleTick = useCallback(() => {
    ticks.current++;
    if (ticks.current === 40 && graphData.nodes.length > 1) {
      graphRef.current?.zoomToFit?.(400, 50);
    }
  }, [graphData.nodes.length]);

  const changeColorMode = (mode: ColorMode) => {
    setColorMode(mode);
    localStorage.setItem(COLOR_MODE_KEY, mode);
  };

  const colorOf = useCallback(
    (node: GraphNode) =>
      colorMode === "knowledge"
        ? LEVEL_COLORS[(progress.get(node.id) ?? UNCHECKED).level]
        : (NODE_COLORS[node.nodeType] ?? NODE_COLORS.concept),
    [colorMode, progress]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setDimensions({ width, height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
    // The container is replaced once mounted
  }, [mounted]);

  const paintNode2D = useCallback(
    (nodeObj: object, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const node = nodeObj as GraphNode;
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const isSelected = node.id === selectedNodeId;
      const isNew = newNodeIds.has(node.id);
      const color = colorOf(node);
      const size = node.isRoot ? 10 : 7;

      // Glow for selected or new nodes
      if (isSelected || isNew) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 20 / globalScale;
      } else {
        ctx.shadowBlur = 0;
      }

      // Draw node circle
      ctx.beginPath();
      ctx.arc(x, y, size / globalScale, 0, 2 * Math.PI);
      ctx.fillStyle = isSelected
        ? color
        : `${color}cc`;
      ctx.fill();

      if (isSelected) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5 / globalScale;
        ctx.stroke();
      }

      ctx.shadowBlur = 0;

      // Ring that fills up with the student's score, readable without color
      const { score, isDue } = progress.get(node.id) ?? UNCHECKED;
      if (colorMode === "knowledge" && score !== null) {
        const start = -Math.PI / 2;
        ctx.beginPath();
        ctx.arc(x, y, (size + 3) / globalScale, start, start + score * 2 * Math.PI);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 / globalScale;
        ctx.stroke();
      }
      if (colorMode === "knowledge" && isDue) {
        ctx.beginPath();
        ctx.arc(
          x + (size + 1) / globalScale,
          y - (size + 1) / globalScale,
          3.5 / globalScale,
          0,
          2 * Math.PI
        );
        ctx.fillStyle = DUE_COLOR;
        ctx.fill();
        ctx.strokeStyle = "#0d1117";
        ctx.lineWidth = 1 / globalScale;
        ctx.stroke();
      }

      // Draw label
      const fontSize = 12 / globalScale;
      ctx.font = `${node.isRoot ? "bold " : ""}${fontSize}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = isSelected ? "#ffffff" : "#c9d1d9";
      ctx.fillText(node.title, x, y + (size + 5) / globalScale);
    },
    [selectedNodeId, newNodeIds, colorOf, colorMode, progress]
  );

  // A larger target than the dot itself, so it's easy to hit with a finger
  const paintTapArea = useCallback(
    (nodeObj: object, color: string, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const { x = 0, y = 0 } = nodeObj as GraphNode;
      ctx.beginPath();
      ctx.arc(x, y, 16 / globalScale, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    },
    []
  );

  const getNodeColor3D = useCallback(
    (nodeObj: object) => colorOf(nodeObj as GraphNode),
    [colorOf]
  );

  // Stable graphData to avoid re-renders
  const stableData = useMemo(
    () => ({
      nodes: graphData.nodes,
      links: graphData.links,
    }),
    [graphData.nodes, graphData.links]
  );

  useEffect(() => {
    const node = graphData.nodes.find((n) => n.id === focus?.nodeId);
    const graph = graphRef.current;
    if (!node || !graph) return;
    const { x = 0, y = 0, z = 0 } = node;
    if (viewMode === "2d") {
      graph.centerAt?.(x, y, 600);
    } else {
      graph.cameraPosition?.({ x, y, z: z + 200 }, { x, y, z }, 600);
    }
    // Only move the map when asked to, not whenever the graph changes
  }, [focus]);

  if (!mounted) {
    return (
      <div
        ref={containerRef}
        className="w-full h-full bg-bg flex items-center justify-center"
      >
        <div className="text-text-secondary text-sm">Loading mindmap...</div>
      </div>
    );
  }

  const levels = graphData.nodes.map((n) => (progress.get(n.id) ?? UNCHECKED).level);

  // Using eslint-disable to avoid react-force-graph generic type conflicts
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const commonProps: Record<string, any> = {
    ref: graphRef,
    graphData: stableData,
    width: dimensions.width,
    height: dimensions.height,
    backgroundColor: "#0d1117",
    linkColor: () => "#30363d",
    linkWidth: 1.5,
    linkDirectionalArrowLength: 4,
    linkDirectionalArrowRelPos: 1,
    linkLabel: (link: GraphLink) => escapeHtml(link.label ?? ""),
    maxZoom: 6,
    onEngineTick: handleTick,
    onNodeClick: (node: object) => onNodeClick(node as GraphNode),
    nodeLabel: (node: object) => {
      const n = node as GraphNode;
      const { level, isDue } = progress.get(n.id) ?? UNCHECKED;
      return [
        `${escapeHtml(n.title)} (${NODE_LABELS[n.nodeType] ?? n.nodeType})`,
        `${LEVEL_LABELS[level]}${isDue ? ", due for review" : ""}`,
      ].join("<br>");
    },
  };

  return (
    <div ref={containerRef} className="w-full h-full relative overflow-hidden">
      {/* Legend */}
      <div className="absolute top-3 left-3 z-10 flex flex-col gap-1.5 bg-bg-secondary/80 backdrop-blur-sm border border-border rounded-lg p-2">
        <div className="flex items-center gap-1">
          <div className="flex items-center gap-0.5 bg-bg-tertiary rounded-md p-0.5" role="group" aria-label="Color the map by">
            {(["knowledge", "type"] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => changeColorMode(mode)}
                aria-pressed={colorMode === mode}
                className={clsx(
                  "px-2 py-1 md:py-0.5 rounded text-xs transition-colors",
                  colorMode === mode
                    ? "bg-bg-secondary text-text-primary"
                    : "text-text-secondary hover:text-text-primary"
                )}
              >
                {mode === "knowledge" ? "What I know" : "Note type"}
              </button>
            ))}
          </div>
          <button
            onClick={() => setLegendOpen((open) => !open)}
            aria-expanded={legendOpen}
            title={legendOpen ? "Hide color key" : "Show color key"}
            className="p-1 text-text-secondary hover:text-text-primary transition-colors"
          >
            {legendOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
        {legendOpen &&
          (colorMode === "knowledge" ? (
            <>
              {(Object.keys(LEVEL_LABELS) as KnowledgeLevel[]).map((level) => (
                <LegendRow
                  key={level}
                  color={LEVEL_COLORS[level]}
                  label={LEVEL_LABELS[level]}
                  count={levels.filter((l) => l === level).length}
                />
              ))}
              <LegendRow
                color={DUE_COLOR}
                label="Due for review"
                count={graphData.nodes.filter((n) => progress.get(n.id)?.isDue).length}
                small
              />
            </>
          ) : (
            (Object.entries(NODE_LABELS) as [NodeType, string][]).map(
              ([type, label]) => (
                <LegendRow key={type} color={NODE_COLORS[type]} label={label} />
              )
            )
          ))}
      </div>

      {graphData.nodes.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-center">
            <div className="text-5xl mb-4">🧠</div>
            <p className="text-text-primary font-semibold text-lg">
              Your knowledge graph is empty
            </p>
            <p className="text-text-secondary text-sm mt-2">
              Ask the AI tutor anything to start building your mindmap
            </p>
          </div>
        </div>
      )}

      {viewMode === "2d" ? (
        <ForceGraph2D
          {...commonProps}
          nodeCanvasObject={paintNode2D}
          nodeCanvasObjectMode={() => "replace"}
          nodePointerAreaPaint={paintTapArea}
          linkDirectionalParticles={2}
          linkDirectionalParticleSpeed={0.004}
          linkDirectionalParticleColor={() => "#4f8ef7"}
        />
      ) : (
        <ForceGraph3D
          {...commonProps}
          nodeColor={getNodeColor3D}
          nodeOpacity={0.9}
          nodeRelSize={5}
          linkOpacity={0.5}
        />
      )}
    </div>
  );
}
