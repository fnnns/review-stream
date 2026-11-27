import type { PlanDocument, PlanEdge, PlanNode, NodeKind, EdgeKind } from "./types";

const NODE_KINDS = new Set<NodeKind>(["file", "module", "class", "function"]);
const EDGE_KINDS = new Set<EdgeKind>(["contains", "imports", "calls"]);

export function parsePlan(text: string): PlanDocument | undefined {
  const json = extractJsonObject(text);
  if (!json) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as { title?: unknown; nodes?: unknown; edges?: unknown };
  if (!Array.isArray(record.nodes)) {
    return undefined;
  }
  const nodes: PlanNode[] = [];
  for (const item of record.nodes) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const node = item as Record<string, unknown>;
    if (typeof node.id !== "string" || !node.id.trim() || typeof node.label !== "string" || !node.label.trim()) {
      continue;
    }
    const kind = typeof node.kind === "string" && NODE_KINDS.has(node.kind as NodeKind) ? (node.kind as NodeKind) : "module";
    nodes.push({
      id: node.id,
      label: node.label.trim(),
      kind,
      parent: typeof node.parent === "string" ? node.parent : undefined,
      file: typeof node.file === "string" ? node.file : undefined,
      symbol: typeof node.symbol === "string" ? node.symbol : undefined,
    });
  }
  if (nodes.length === 0) {
    return undefined;
  }
  const ids = new Set(nodes.map((node) => node.id));
  const edges: PlanEdge[] = [];
  if (Array.isArray(record.edges)) {
    for (const item of record.edges) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const edge = item as Record<string, unknown>;
      if (typeof edge.from !== "string" || typeof edge.to !== "string") {
        continue;
      }
      if (!ids.has(edge.from) || !ids.has(edge.to)) {
        continue;
      }
      const kind =
        typeof edge.kind === "string" && EDGE_KINDS.has(edge.kind as EdgeKind) ? (edge.kind as EdgeKind) : "calls";
      edges.push({ from: edge.from, to: edge.to, kind });
    }
  }
  const title = typeof record.title === "string" && record.title.trim() ? record.title.trim() : "Architecture";
  return { title, nodes, edges };
}

function extractJsonObject(text: string): string | undefined {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const source = fenced ? fenced[1] : text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return undefined;
  }
  return source.slice(start, end + 1);
}
