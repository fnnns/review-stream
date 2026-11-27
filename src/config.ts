export type ProviderKind = "openai" | "mock";
export type AutoPauseLevel = "off" | "high" | "medium";

export interface ReviewConfig {
  provider: ProviderKind;
  baseUrl: string;
  model: string;
  charsPerSecond: number;
  instant: boolean;
  temperature: number;
  maxTokens: number;
  requestTimeoutMs: number;
  newFileLanguage: string;
  planFirst: boolean;
  showGraphOnStart: boolean;
  autoPauseOnRisk: AutoPauseLevel;
  llmRiskReview: boolean;
}

export const DEFAULT_CONFIG: ReviewConfig = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  charsPerSecond: 80,
  instant: false,
  temperature: 0.2,
  maxTokens: 0,
  requestTimeoutMs: 120_000,
  newFileLanguage: "typescript",
  planFirst: true,
  showGraphOnStart: true,
  autoPauseOnRisk: "high",
  llmRiskReview: false,
};

export const SECRET_KEY = "reviewStream.apiKey";

export function parseReviewConfig(raw: Partial<Record<keyof ReviewConfig, unknown>>): ReviewConfig {
  return {
    provider: raw.provider === "mock" ? "mock" : "openai",
    baseUrl: nonEmptyString(raw.baseUrl, DEFAULT_CONFIG.baseUrl),
    model: nonEmptyString(raw.model, DEFAULT_CONFIG.model),
    charsPerSecond: positiveNumber(raw.charsPerSecond, DEFAULT_CONFIG.charsPerSecond, 1, 20_000),
    instant: raw.instant === true,
    temperature: positiveNumber(raw.temperature, DEFAULT_CONFIG.temperature, 0, 2),
    maxTokens: positiveNumber(raw.maxTokens, 0, 0, 200_000),
    requestTimeoutMs: positiveNumber(raw.requestTimeoutMs, DEFAULT_CONFIG.requestTimeoutMs, 1000, 600_000),
    newFileLanguage: nonEmptyString(raw.newFileLanguage, DEFAULT_CONFIG.newFileLanguage),
    planFirst: raw.planFirst !== false,
    showGraphOnStart: raw.showGraphOnStart !== false,
    autoPauseOnRisk: parseAutoPause(raw.autoPauseOnRisk),
    llmRiskReview: raw.llmRiskReview === true,
  };
}

function parseAutoPause(value: unknown): AutoPauseLevel {
  return value === "off" || value === "medium" || value === "high" ? value : DEFAULT_CONFIG.autoPauseOnRisk;
}

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function positiveNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}
