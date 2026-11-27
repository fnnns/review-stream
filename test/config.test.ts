import { describe, expect, it } from "vitest";
import { parseReviewConfig } from "../src/config";
import { formatStatus } from "../src/ui/statusText";

describe("parseReviewConfig", () => {
  it("fills defaults and clamps bad numbers", () => {
    expect(parseReviewConfig({})).toMatchObject({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      charsPerSecond: 80,
      instant: false,
      planFirst: true,
      showGraphOnStart: true,
      autoPauseOnRisk: "high",
      llmRiskReview: false,
    });
    expect(parseReviewConfig({ planFirst: false, autoPauseOnRisk: "off", llmRiskReview: true })).toMatchObject({
      planFirst: false,
      autoPauseOnRisk: "off",
      llmRiskReview: true,
    });
    expect(parseReviewConfig({ provider: "mock", charsPerSecond: 0, instant: true }).provider).toBe("mock");
    expect(parseReviewConfig({ charsPerSecond: 0 }).charsPerSecond).toBe(1);
    expect(parseReviewConfig({ baseUrl: "  http://localhost:11434/v1  " }).baseUrl).toBe(
      "http://localhost:11434/v1",
    );
  });
});

describe("formatStatus", () => {
  it("describes generating, paused, and instant speed", () => {
    expect(
      formatStatus({ phase: "streaming", charsPerSecond: 80, instant: false, bufferedChars: 12 }).text,
    ).toBe("$(loading~spin) Review: generating · 80 ch/s · buffer 12");
    expect(formatStatus({ phase: "paused", charsPerSecond: 80, instant: true, bufferedChars: 0 }).text).toBe(
      "$(debug-pause) Review: paused · instant",
    );
    expect(formatStatus({ phase: "idle", charsPerSecond: 40, instant: false, bufferedChars: 0 }).text).toContain(
      "idle",
    );
  });
});
