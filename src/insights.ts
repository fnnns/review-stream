import { buildGraph } from "./graph/build";
import { layoutGraph, type GraphLayout } from "./graph/layout";
import { languageFromFile, parseSource } from "./graph/parseSource";
import type { ArchGraph, PlanDocument } from "./graph/types";
import { shiftFindings } from "./risk/review";
import { scanRisks, type RiskFinding } from "./risk/rules";

export interface InsightModule {
  file: string;
  text: string;
  languageId?: string;
}

export interface InsightInput {
  fullText: string;
  regionStart: number;
  regionEnd: number;
  languageId: string;
  activeFile: string;
  title: string;
  plan?: PlanDocument;
  modules: InsightModule[];
  /** LLM notes whose offsets are relative to the generated region. */
  llmFindings?: RiskFinding[];
}

export interface InsightResult {
  findings: RiskFinding[];
  graph: ArchGraph;
  layout: GraphLayout;
}

/** Recompute risks and the architecture graph from the current text. */
export function analyzeInsights(input: InsightInput): InsightResult {
  const start = clamp(input.regionStart, 0, input.fullText.length);
  const end = clamp(input.regionEnd, start, input.fullText.length);
  const generated = input.fullText.slice(start, end);
  const local = shiftFindings(scanRisks(generated, input.languageId), start);
  const llm = shiftFindings(input.llmFindings ?? [], start).filter(
    (finding) => finding.start >= start && finding.start < input.fullText.length,
  );
  const findings = dedupeFindings([...local, ...llm]);

  const modules = [
    ...input.modules
      .filter((module) => module.file !== input.activeFile)
      .map((module) => ({
        file: module.file,
        parsed: parseSource(module.text, module.languageId ?? languageFromFile(module.file)),
      })),
    { file: input.activeFile, parsed: parseSource(input.fullText, input.languageId) },
  ];
  const graph = buildGraph({
    title: input.title,
    plan: input.plan,
    modules,
    activeFile: input.activeFile,
    activeOffset: end > start ? end - 1 : end,
    risks: findings.map((finding) => ({
      file: input.activeFile,
      start: finding.start,
      end: finding.end,
      severity: finding.severity,
    })),
  });
  return { findings, graph, layout: layoutGraph(graph) };
}

function dedupeFindings(findings: RiskFinding[]): RiskFinding[] {
  const seen = new Set<string>();
  const kept: RiskFinding[] = [];
  for (const finding of findings) {
    const key = `${finding.rule}@${finding.start}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(finding);
  }
  return kept.sort((a, b) => a.start - b.start);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
