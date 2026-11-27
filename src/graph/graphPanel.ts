import * as vscode from "vscode";
import { randomBytes } from "crypto";
import type { GraphLayout } from "./layout";
import { renderGraphHtml } from "./graphView";

/**
 * Editor-beside panel. The diagram is redrawn from layout messages so it can
 * follow generation without rebuilding the webview.
 */
export class GraphPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private latest: GraphLayout | undefined;

  constructor(private readonly onReveal: (id: string) => void) {}

  show(): void {
    if (!this.panel) {
      this.panel = vscode.window.createWebviewPanel(
        "reviewStream.graph",
        "Review Stream Architecture",
        vscode.ViewColumn.Beside,
        { enableScripts: true, retainContextWhenHidden: true },
      );
      const nonce = randomBytes(16).toString("hex");
      this.panel.webview.html = renderGraphHtml(this.panel.webview.cspSource, nonce);
      this.panel.webview.onDidReceiveMessage((message: { type?: string; id?: string }) => {
        if (message?.type === "reveal" && message.id) {
          this.onReveal(message.id);
        }
        if (message?.type === "ready") {
          this.post();
        }
      });
      this.panel.onDidDispose(() => {
        this.panel = undefined;
      });
    }
    this.panel.reveal(vscode.ViewColumn.Beside, true);
    this.post();
  }

  update(layout: GraphLayout): void {
    this.latest = layout;
    this.post();
  }

  dispose(): void {
    this.panel?.dispose();
    this.panel = undefined;
  }

  private post(): void {
    if (!this.panel || !this.latest) {
      return;
    }
    void this.panel.webview.postMessage({ type: "graph", layout: this.latest });
  }
}
