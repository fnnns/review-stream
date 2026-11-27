import * as vscode from "vscode";
import { SECRET_KEY } from "./config";

export async function readApiKey(secrets: vscode.SecretStorage): Promise<string | undefined> {
  const value = (await secrets.get(SECRET_KEY))?.trim();
  return value || undefined;
}

export async function writeApiKey(secrets: vscode.SecretStorage, apiKey: string): Promise<void> {
  await secrets.store(SECRET_KEY, apiKey.trim());
}

export async function clearApiKey(secrets: vscode.SecretStorage): Promise<void> {
  await secrets.delete(SECRET_KEY);
}
