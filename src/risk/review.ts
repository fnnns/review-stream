import type { ChatMessage } from "../provider/types";
import { isPlaceholderSecret, type RiskFinding, type RiskSeverity } from "./rules";

export type AutoPauseLevel = "off" | "high" | "medium";

const RANK: Record<RiskSeverity, number> = { low: 1, medium: 2, high: 3 };

export function severityRank(severity: RiskSeverity): number {
  return RANK[severity];
}

export function maxSeverity(left: RiskSeverity | "none", right: RiskSeverity | "none"): RiskSeverity | "none" {
  if (left === "none") {
    return right;
  }
  if (right === "none") {
    return left;
  }
  return RANK[left] >= RANK[right] ? left : right;
}

export function riskKey(finding: Pick<RiskFinding, "rule" | "start" | "end">): string {
  return `${finding.rule}@${finding.start}-${finding.end}`;
}

/** Findings that should pause generation and have not already paused once. */
export function newPausingFindings(
  findings: RiskFinding[],
  seen: ReadonlySet<string>,
  level: AutoPauseLevel,
): RiskFinding[] {
  if (level === "off") {
    return [];
  }
  const minimum = level === "high" ? RANK.high : RANK.medium;
  return findings.filter((finding) => severityRank(finding.severity) >= minimum && !seen.has(riskKey(finding)));
}

export function buildRiskReviewMessages(code: string, languageId = "plaintext"): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "You are a security review JSON assistant.",
        "Look at the code and return JSON only, with no markdown fence.",
        'Shape: {"findings":[{"rule":"llm-review","severity":"high|medium|low","start":0,"end":0,"message":"short","detail":"why it is risky and what to do"}]}',
        "start and end are UTF-16 indexes into the code you were given.",
        "Mention only issues a reviewer should pause for. If there are none, return {\"findings\":[]}.",
      ].join("\n"),
    },
    {
      role: "user",
      content: `Language: ${languageId}\n\nCode:\n${code}`,
    },
  ];
}

export function isRiskReviewPrompt(messages: ChatMessage[]): boolean {
  return messages.some(
    (message) => message.role === "system" && message.content.includes("security review JSON"),
  );
}

export function parseLlmRiskReview(text: string, codeLength: number): RiskFinding[] {
  const json = extractJsonObject(text);
  if (!json) {
    return [];
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return [];
  }
  if (!value || typeof value !== "object" || !Array.isArray((value as { findings?: unknown }).findings)) {
    return [];
  }
  const findings: RiskFinding[] = [];
  for (const item of (value as { findings: unknown[] }).findings) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    const start = typeof record.start === "number" ? Math.floor(record.start) : -1;
    const end = typeof record.end === "number" ? Math.floor(record.end) : -1;
    if (start < 0 || end <= start || start >= codeLength) {
      continue;
    }
    const severity = record.severity === "high" || record.severity === "low" ? record.severity : "medium";
    const message = typeof record.message === "string" && record.message.trim() ? record.message.trim() : "Review note";
    const detail =
      typeof record.detail === "string" && record.detail.trim()
        ? record.detail.trim()
        : "The model flagged this span during the optional review pass.";
    findings.push({
      rule: typeof record.rule === "string" && record.rule.trim() ? record.rule.trim() : "llm-review",
      severity,
      message,
      detail,
      start,
      end: Math.min(end, codeLength),
      snippet: message.slice(0, 80),
    });
  }
  return findings;
}

export function shiftFindings(findings: RiskFinding[], offset: number): RiskFinding[] {
  if (offset === 0) {
    return findings;
  }
  return findings.map((finding) => ({
    ...finding,
    start: finding.start + offset,
    end: finding.end + offset,
  }));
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

export { isPlaceholderSecret };
