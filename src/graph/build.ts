import { maxSeverity } from "../risk/review";
import type { RiskSeverity } from "../risk/rules";
import type { ArchGraph, GraphEdge, GraphNode, ParsedSource, PlanDocument, SourceSymbol } from "./types";

export interface GraphModule {
  file: string;
  parsed: ParsedSource;
}

export interface GraphRisk {
  file: string;
  start: number;
  end: number;
  severity: RiskSeverity;
}

/**
 * Combine an optional model plan with symbols parsed from files.
 * The plan supplies the intended shape. Parsed symbols fill in offsets,
 * mark what already exists, and add anything the plan did not mention.
 */
export function buildGraph(input: {
  title: string;
  plan?: PlanDocument;
  modules: GraphModule[];
  activeFile?: string;
  activeOffset?: number;
  risks?: GraphRisk[];
}): ArchGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  if (input.plan) {
    for (const node of input.plan.nodes) {
      nodes.set(node.id, {
        ...node,
        status: "planned",
        risk: "none",
      });
    }
    edges.push(...input.plan.edges);
  }

  const loaded = new Set(input.modules.map((module) => module.file));
  for (const module of input.modules) {
    const fileNode = ensureFileNode(nodes, module.file, input.activeFile, loaded);
    for (const symbol of module.parsed.symbols) {
      const node = bindSymbol(nodes, module.file, symbol, fileNode.id);
      pushEdge(edges, { from: fileNode.id, to: node.id, kind: "contains" });
    }
    for (const call of module.parsed.calls) {
      const from = findSymbol(nodes, module.file, call.caller);
      const to = findSymbol(nodes, module.file, call.callee) ?? findSymbolAnywhere(nodes, call.callee);
      if (from && to && from.id !== to.id) {
        pushEdge(edges, { from: from.id, to: to.id, kind: "calls" });
      }
    }
    for (const imported of module.parsed.imports) {
      const target = findFileBySpecifier(nodes, imported.specifier);
      if (target && target.id !== fileNode.id) {
        pushEdge(edges, { from: fileNode.id, to: target.id, kind: "imports" });
      }
    }
  }

  let activeNodeId: string | undefined;
  if (input.activeFile !== undefined && input.activeOffset !== undefined) {
    const inside = [...nodes.values()].filter(
      (node) =>
        node.file === input.activeFile &&
        node.start !== undefined &&
        node.end !== undefined &&
        input.activeOffset !== undefined &&
        input.activeOffset >= node.start &&
        input.activeOffset < node.end,
    );
    inside.sort((a, b) => a.end! - a.start! - (b.end! - b.start!));
    const active = inside[0] ?? [...nodes.values()].find((node) => node.file === input.activeFile && isFileKind(node));
    if (active) {
      active.status = "writing";
      activeNodeId = active.id;
    }
  }

  for (const risk of input.risks ?? []) {
    for (const node of nodes.values()) {
      const sameFile = !node.file || node.file === risk.file;
      if (!sameFile) {
        continue;
      }
      const covers =
        node.start !== undefined &&
        node.end !== undefined &&
        risk.start < node.end &&
        risk.end > node.start;
      if (covers || (isFileKind(node) && node.file === risk.file)) {
        node.risk = maxSeverity(node.risk, risk.severity);
      }
    }
  }

  return {
    title: input.plan?.title || input.title,
    nodes: [...nodes.values()],
    edges,
    activeNodeId,
  };
}

function ensureFileNode(
  nodes: Map<string, GraphNode>,
  file: string,
  activeFile: string | undefined,
  loaded: Set<string>,
): GraphNode {
  const exact = [...nodes.values()].find((node) => isFileKind(node) && node.file === file);
  if (exact) {
    exact.status = exact.status === "writing" ? "writing" : "present";
    return exact;
  }
  if (file === activeFile) {
    const adoptable = [...nodes.values()].filter(
      (node) => isFileKind(node) && node.status === "planned" && (!node.file || !loaded.has(node.file)),
    );
    if (adoptable.length === 1) {
      const adopted = adoptable[0];
      adopted.file = file;
      adopted.status = "present";
      return adopted;
    }
  }
  const created: GraphNode = {
    id: `file:${file}`,
    kind: "file",
    label: basename(file),
    file,
    status: "present",
    risk: "none",
  };
  nodes.set(created.id, created);
  return created;
}

function bindSymbol(nodes: Map<string, GraphNode>, file: string, symbol: SourceSymbol, fileNodeId: string): GraphNode {
  const already = [...nodes.values()].find(
    (node) => node.file === file && node.symbol === symbol.name && node.start !== undefined,
  );
  if (already) {
    already.end = Math.max(already.end ?? symbol.end, symbol.end);
    already.status = already.status === "writing" ? "writing" : "present";
    return already;
  }
  const planned = [...nodes.values()].find(
    (node) =>
      (node.kind === "function" || node.kind === "class") &&
      node.start === undefined &&
      (node.symbol === symbol.name || node.label === symbol.name) &&
      (!node.file || node.file === file || sameBase(node.file, file) || node.parent === fileNodeId),
  );
  if (planned) {
    planned.file = file;
    planned.symbol = symbol.name;
    planned.start = symbol.start;
    planned.end = symbol.end;
    planned.parent = planned.parent ?? fileNodeId;
    planned.kind = symbol.kind === "class" ? "class" : "function";
    planned.status = "present";
    return planned;
  }
  const created: GraphNode = {
    id: `sym:${file}:${symbol.name}`,
    kind: symbol.kind === "class" ? "class" : "function",
    label: symbol.name,
    symbol: symbol.name,
    file,
    parent: fileNodeId,
    start: symbol.start,
    end: symbol.end,
    status: "present",
    risk: "none",
  };
  nodes.set(created.id, created);
  return created;
}

function findSymbol(nodes: Map<string, GraphNode>, file: string, name: string): GraphNode | undefined {
  return [...nodes.values()].find((node) => node.file === file && (node.symbol === name || node.label === name));
}

function findSymbolAnywhere(nodes: Map<string, GraphNode>, name: string): GraphNode | undefined {
  return [...nodes.values()].find((node) => node.symbol === name || (node.kind === "function" && node.label === name));
}

function findFileBySpecifier(nodes: Map<string, GraphNode>, specifier: string): GraphNode | undefined {
  const base = basename(specifier).replace(/\.(tsx?|jsx?|mjs|cjs|py|go)$/, "");
  return [...nodes.values()].find((node) => {
    if (!isFileKind(node) || !node.file) {
      return false;
    }
    const fileBase = basename(node.file).replace(/\.(tsx?|jsx?|mjs|cjs|py|go)$/, "");
    return fileBase === base || node.file.endsWith(`/${specifier}`) || node.label === specifier;
  });
}

function pushEdge(edges: GraphEdge[], edge: GraphEdge): void {
  if (edges.some((item) => item.from === edge.from && item.to === edge.to && item.kind === edge.kind)) {
    return;
  }
  edges.push(edge);
}

function isFileKind(node: GraphNode): boolean {
  return node.kind === "file" || node.kind === "module";
}

function sameBase(left: string, right: string): boolean {
  return basename(left) === basename(right);
}

function basename(file: string): string {
  const parts = file.split(/[/\\]/);
  return parts[parts.length - 1] || file;
}
