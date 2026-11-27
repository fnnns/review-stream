import * as vscode from "vscode";
import { parseReviewConfig, type ReviewConfig } from "./config";

export function readWorkspaceConfig(): ReviewConfig {
  const config = vscode.workspace.getConfiguration("reviewStream");
  return parseReviewConfig({
    provider: config.get("provider"),
    baseUrl: config.get("baseUrl"),
    model: config.get("model"),
    charsPerSecond: config.get("charsPerSecond"),
    instant: config.get("instant"),
    temperature: config.get("temperature"),
    maxTokens: config.get("maxTokens"),
    requestTimeoutMs: config.get("requestTimeoutMs"),
    newFileLanguage: config.get("newFileLanguage"),
    planFirst: config.get("planFirst"),
    showGraphOnStart: config.get("showGraphOnStart"),
    autoPauseOnRisk: config.get("autoPauseOnRisk"),
    llmRiskReview: config.get("llmRiskReview"),
  });
}

export async function persistSpeed(charsPerSecond: number, instant: boolean): Promise<void> {
  const config = vscode.workspace.getConfiguration("reviewStream");
  await config.update("charsPerSecond", charsPerSecond, vscode.ConfigurationTarget.Global);
  await config.update("instant", instant, vscode.ConfigurationTarget.Global);
}
