import { describe, expect, it } from "vitest";
import { newPausingFindings, parseLlmRiskReview, riskKey } from "../src/risk/review";
import { isPlaceholderSecret, scanRisks } from "../src/risk/rules";

function rulesIn(source: string): string[] {
  return scanRisks(source).map((finding) => finding.rule);
}

describe("scanRisks", () => {
  it("flags a hardcoded secret and ignores placeholders and env lookups", () => {
    const source = [
      'const apiKey = "sk-live-demo-not-a-real-key";',
      'const password = "changeme";',
      "const token = process.env.TOKEN;",
      "const aws = 'AKIAIOSFODNN7EXAMPLE';",
      "-----BEGIN PRIVATE KEY-----",
    ].join("\n");
    const findings = scanRisks(source);
    expect(findings.filter((finding) => finding.rule === "hardcoded-secret").length).toBe(3);
    expect(findings.some((finding) => finding.snippet.includes("changeme"))).toBe(false);
    expect(findings.some((finding) => finding.snippet.includes("process.env"))).toBe(false);
    expect(isPlaceholderSecret("changeme")).toBe(true);
    expect(isPlaceholderSecret("sk-live-demo-not-a-real-key")).toBe(false);
  });

  it("flags eval, shell execution, and SQL concatenation", () => {
    const source = [
      "eval(userInput);",
      "new Function(code)();",
      "child_process.exec(cmd);",
      'os.system("ls " + name)',
      'db.query("SELECT * FROM users WHERE id = " + id);',
      "subprocess.run(args)",
      "subprocess.run(cmd, shell=True)",
    ].join("\n");
    const rules = rulesIn(source);
    expect(rules).toContain("eval-exec");
    expect(rules).toContain("shell-injection");
    expect(rules).toContain("sql-concat");
    expect(rules.filter((rule) => rule === "shell-injection").length).toBe(3);
  });

  it("flags unsafe loaders, disabled TLS, swallowed errors, deletes, network, and installs", () => {
    const source = [
      "pickle.loads(blob)",
      "yaml.safe_load(blob)",
      "yaml.load(blob)",
      "rejectUnauthorized: false",
      "catch (error) {}",
      "except Exception:\\n    pass".replace("\\n", "\n"),
      "fs.unlink(path)",
      "rm -rf /tmp/build",
      "await fetch(url)",
      "npm install left-pad",
      "// eval(not really)",
    ].join("\n");
    const rules = rulesIn(source);
    expect(rules).toContain("unsafe-deserialize");
    expect(rules.filter((rule) => rule === "unsafe-deserialize")).toEqual([
      "unsafe-deserialize",
      "unsafe-deserialize",
    ]);
    expect(rules).toContain("tls-verify-disabled");
    expect(rules.filter((rule) => rule === "exception-swallow").length).toBe(2);
    expect(rules.filter((rule) => rule === "file-deletion")).toEqual(["file-deletion", "file-deletion"]);
    expect(rules).toContain("network-call");
    expect(rules).toContain("dependency-install");
    expect(rules).not.toContain("eval-exec");
  });

  it("assigns higher severity to secrets than to network calls", () => {
    const secret = scanRisks('const apiKey = "abcdefghij123456";')[0];
    const network = scanRisks("fetch('/health')")[0];
    expect(secret?.severity).toBe("high");
    expect(network?.severity).toBe("medium");
    expect(secret && secret.end > secret.start).toBe(true);
  });
});

describe("auto-pause and LLM review notes", () => {
  it("pauses only on new findings at or above the configured level", () => {
    const findings = scanRisks('const apiKey = "abcdefghij123456";\nfetch("/x");');
    const seen = new Set<string>();
    expect(newPausingFindings(findings, seen, "off")).toEqual([]);
    const high = newPausingFindings(findings, seen, "high");
    expect(high.map((finding) => finding.rule)).toEqual(["hardcoded-secret"]);
    for (const finding of findings) {
      seen.add(riskKey(finding));
    }
    expect(newPausingFindings(findings, seen, "medium")).toEqual([]);
    expect(newPausingFindings(findings, new Set(), "medium").map((finding) => finding.rule)).toEqual([
      "hardcoded-secret",
      "network-call",
    ]);
  });

  it("parses an LLM review payload and drops offsets outside the code", () => {
    const raw = '```json\n{"findings":[{"rule":"llm-review","severity":"high","start":2,"end":6,"message":"check this","detail":"because"},{"start":80,"end":90,"message":"nope"}]}\n```';
    const findings = parseLlmRiskReview(raw, 20);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: "llm-review", severity: "high", start: 2, end: 6, message: "check this" });
  });
});
