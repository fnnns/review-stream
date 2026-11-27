import type { RiskSeverity } from "../risk/rules";

export type NodeKind = "file" | "module" | "class" | "function";
export type EdgeKind = "contains" | "imports" | "calls";
export type NodeStatus = "planned" | "present" | "writing";
export type NodeRisk = "none" | RiskSeverity;

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  file?: string;
  symbol?: string;
  parent?: string;
  /** Inclusive UTF-16 offset in `file`, when the symbol has been seen. */
  start?: number;
  end?: number;
  status: NodeStatus;
  risk: NodeRisk;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
}

export interface ArchGraph {
  title: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  activeNodeId?: string;
}

export interface PlanNode {
  id: string;
  kind: NodeKind;
  label: string;
  parent?: string;
  file?: string;
  symbol?: string;
}

export interface PlanEdge {
  from: string;
  to: string;
  kind: EdgeKind;
}

export interface PlanDocument {
  title: string;
  nodes: PlanNode[];
  edges: PlanEdge[];
}

export interface SourceSymbol {
  name: string;
  kind: "function" | "class";
  start: number;
  end: number;
}

export interface SourceImport {
  specifier: string;
  locals: string[];
  start: number;
}

export interface SourceCall {
  caller: string;
  callee: string;
}

export interface ParsedSource {
  symbols: SourceSymbol[];
  imports: SourceImport[];
  calls: SourceCall[];
}
