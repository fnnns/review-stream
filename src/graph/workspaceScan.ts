import * as vscode from "vscode";
import { languageFromFile } from "./parseSource";
import type { InsightModule } from "../insights";

const INCLUDE = "**/*.{ts,tsx,js,jsx,mjs,cjs,py,go}";
const EXCLUDE = "**/{node_modules,dist,out,build,vendor,.git,coverage}/**";
const MAX_FILES = 30;
const MAX_BYTES = 180_000;

/** Read a bounded set of workspace sources for the architecture graph. */
export async function scanWorkspaceSources(): Promise<InsightModule[]> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return [];
  }
  const uris = await vscode.workspace.findFiles(INCLUDE, EXCLUDE, MAX_FILES);
  const modules: InsightModule[] = [];
  for (const uri of uris) {
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      if (bytes.byteLength > MAX_BYTES) {
        continue;
      }
      const file = vscode.workspace.asRelativePath(uri);
      modules.push({
        file,
        text: new TextDecoder().decode(bytes),
        languageId: languageFromFile(file),
      });
    } catch {
      // Unreadable files just stay off the diagram.
    }
  }
  return modules;
}
