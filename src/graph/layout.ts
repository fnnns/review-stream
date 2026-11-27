import type { ArchGraph, GraphEdge, GraphNode } from "./types";

export interface PositionedNode extends GraphNode {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphLayout {
  title: string;
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: GraphEdge[];
  activeNodeId?: string;
}

const NODE_WIDTH = 172;
const NODE_HEIGHT = 42;
const GAP_X = 64;
const GAP_Y = 16;
const PAD = 24;

/** One column per file. Functions and classes stack under that file. */
export function layoutGraph(graph: ArchGraph): GraphLayout {
  const columns = columnsOf(graph.nodes);
  const positioned: PositionedNode[] = [];
  let width = PAD * 2;
  let height = PAD * 2;
  columns.forEach((column, index) => {
    let y = PAD;
    const x = PAD + index * (NODE_WIDTH + GAP_X);
    const seen = new Set<string>();
    for (const node of column) {
      if (seen.has(node.id)) {
        continue;
      }
      seen.add(node.id);
      positioned.push({ ...node, x, y, width: NODE_WIDTH, height: NODE_HEIGHT });
      y += NODE_HEIGHT + GAP_Y;
    }
    width = Math.max(width, x + NODE_WIDTH + PAD);
    height = Math.max(height, y - GAP_Y + PAD);
  });
  return {
    title: graph.title,
    width: Math.max(width, 360),
    height: Math.max(height, 180),
    nodes: positioned,
    edges: graph.edges,
    activeNodeId: graph.activeNodeId,
  };
}

function columnsOf(nodes: GraphNode[]): GraphNode[][] {
  const roots = nodes.filter((node) => node.kind === "file" || node.kind === "module");
  const placed = new Set<string>();
  const columns: GraphNode[][] = [];
  for (const root of roots) {
    const children = nodes.filter(
      (node) =>
        node.id !== root.id &&
        (node.parent === root.id ||
          (node.file === root.file && node.kind !== "file" && node.kind !== "module" && !node.parent)),
    );
    const column = [root, ...children];
    for (const node of column) {
      placed.add(node.id);
    }
    columns.push(column);
  }
  const orphans = nodes.filter((node) => !placed.has(node.id));
  if (orphans.length > 0) {
    columns.push(orphans);
  }
  if (columns.length === 0) {
    columns.push([]);
  }
  return columns;
}
