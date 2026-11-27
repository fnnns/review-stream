import { describe, expect, it } from "vitest";
import { buildGraph } from "../src/graph/build";
import { layoutGraph } from "../src/graph/layout";
import { parsePlan } from "../src/graph/plan";
import { parseSource } from "../src/graph/parseSource";
import { analyzeInsights } from "../src/insights";
import { renderMock } from "../src/provider/mock";
import { buildPlanMessages } from "../src/promptFormat";
import { scanRisks } from "../src/risk/rules";

const sample = `
import helper from "./helper";

export function reviewedResult() {
  return { reviewed: true };
}

export function loadConfig() {
  const apiKey = "sk-live-demo-not-a-real-key";
  return { apiKey, result: reviewedResult() };
}
`;

describe("parseSource", () => {
  it("finds functions, imports, and calls in TypeScript", () => {
    const parsed = parseSource(sample, "typescript");
    expect(parsed.symbols.map((symbol) => symbol.name)).toEqual(["reviewedResult", "loadConfig"]);
    expect(parsed.imports.map((item) => item.specifier)).toContain("./helper");
    expect(parsed.calls).toContainEqual({ caller: "loadConfig", callee: "reviewedResult" });
    const load = parsed.symbols.find((symbol) => symbol.name === "loadConfig");
    expect(load && sample.slice(load.start, load.end)).toContain("reviewedResult()");
  });

  it("finds Python blocks by indentation", () => {
    const source = "import os\n\ndef outer():\n    def inner():\n        return 1\n    return inner()\n\ndef other():\n    return os\n";
    const parsed = parseSource(source, "python");
    expect(parsed.symbols.map((symbol) => symbol.name)).toEqual(["outer", "inner", "other"]);
    const outer = parsed.symbols[0];
    const inner = parsed.symbols[1];
    expect(outer && inner && outer.end > inner.end).toBe(true);
    expect(parsed.calls).toContainEqual({ caller: "outer", callee: "inner" });
    expect(parsed.imports.some((item) => item.locals.includes("os"))).toBe(true);
  });
});

describe("architecture plan and live graph", () => {
  it("accepts a fenced plan and rejects text that is not a plan", () => {
    const plan = parsePlan('Sure\n```json\n{"title":"Billing","nodes":[{"id":"a","kind":"file","label":"bill.ts"}],"edges":[]}\n```');
    expect(plan?.title).toBe("Billing");
    expect(plan?.nodes).toHaveLength(1);
    expect(parsePlan("no json here")).toBeUndefined();
    expect(parsePlan('{"nodes":[]}')).toBeUndefined();
  });

  it("highlights the function currently being written and attaches risk", () => {
    const plan = parsePlan(
      renderMock(
        buildPlanMessages({ instruction: "add a helper", before: "", after: "", languageId: "typescript" }),
      ),
    );
    expect(plan?.nodes.map((node) => node.id)).toEqual(["file", "reviewedResult", "loadConfig"]);
    const parsed = parseSource(sample, "typescript");
    const secret = scanRisks(sample).find((finding) => finding.rule === "hardcoded-secret");
    expect(secret).toBeTruthy();
    const load = parsed.symbols.find((symbol) => symbol.name === "loadConfig");
    const graph = buildGraph({
      title: "demo",
      plan,
      modules: [{ file: "generated.ts", parsed }],
      activeFile: "generated.ts",
      activeOffset: load ? load.start + 5 : 0,
      risks: secret
        ? [{ file: "generated.ts", start: secret.start, end: secret.end, severity: secret.severity }]
        : [],
    });
    const active = graph.nodes.find((node) => node.id === graph.activeNodeId);
    expect(active?.label).toBe("loadConfig");
    expect(active?.status).toBe("writing");
    expect(active?.risk).toBe("high");
    expect(graph.nodes.find((node) => node.label === "reviewedResult")?.status).toBe("present");
    expect(graph.edges).toContainEqual({ from: "loadConfig", to: "reviewedResult", kind: "calls" });
  });

  it("lays file columns out without overlapping boxes", () => {
    const graph = buildGraph({
      title: "two files",
      modules: [
        { file: "a.ts", parsed: parseSource("export function alpha() { return 1; }\n", "typescript") },
        {
          file: "b.ts",
          parsed: parseSource('import alpha from "./a";\nexport function beta() { return alpha(); }\n', "typescript"),
        },
      ],
    });
    const layout = layoutGraph(graph);
    expect(layout.nodes.length).toBeGreaterThanOrEqual(4);
    const boxes = layout.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, r: node.x + node.width, b: node.y + node.height }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a || !b) {
          continue;
        }
        const overlap = a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
        expect(overlap).toBe(false);
      }
    }
    expect(layout.edges.some((edge) => edge.kind === "imports")).toBe(true);
  });

  it("follows the generated region as analyzeInsights sees more of the file", () => {
    const full = sample;
    const early = full.indexOf("reviewedResult");
    const later = full.indexOf("sk-live-demo-not-a-real-key");
    const plan = parsePlan(
      renderMock(buildPlanMessages({ instruction: "add a helper", before: "", after: "" })),
    );
    const first = analyzeInsights({
      fullText: full,
      regionStart: 0,
      regionEnd: early + "reviewedResult".length,
      languageId: "typescript",
      activeFile: "Untitled-1",
      title: "add a helper",
      plan,
      modules: [],
    });
    expect(first.graph.nodes.find((node) => node.id === first.graph.activeNodeId)?.label).toBe("reviewedResult");
    expect(first.findings).toEqual([]);
    const second = analyzeInsights({
      fullText: full,
      regionStart: 0,
      regionEnd: later + "sk-live-demo-not-a-real-key".length + 1,
      languageId: "typescript",
      activeFile: "Untitled-1",
      title: "add a helper",
      plan,
      modules: [],
    });
    expect(second.graph.nodes.find((node) => node.id === second.graph.activeNodeId)?.label).toBe("loadConfig");
    expect(second.findings.some((finding) => finding.rule === "hardcoded-secret")).toBe(true);
    expect(second.graph.nodes.find((node) => node.label === "loadConfig")?.risk).toBe("high");
  });
});
