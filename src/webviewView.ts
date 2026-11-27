import * as vscode from "vscode";
import { randomBytes } from "crypto";
import type { ReviewController, ReviewSnapshot } from "./reviewController";
import { renderSidebarHtml } from "./ui/webviewHtml";

interface StartMessage {
  type: "start";
  prompt?: string;
  target?: "cursor" | "newFile";
  languageId?: string;
}

interface SpeedMessage {
  type: "setSpeed";
  charsPerSecond?: number;
  instant?: boolean;
}

type Incoming =
  | StartMessage
  | SpeedMessage
  | { type: "pause" }
  | { type: "resume" }
  | { type: "stop" }
  | { type: "ready" };

export class ReviewViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | undefined;

  constructor(private readonly controller: ReviewController) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    const nonce = randomBytes(16).toString("hex");
    view.webview.html = renderSidebarHtml(view.webview.cspSource, nonce);
    view.webview.onDidReceiveMessage((message: Incoming) => {
      void this.onMessage(message);
    });
    const subscription = this.controller.onDidChange(() => {
      void this.postState();
    });
    view.onDidDispose(() => subscription.dispose());
    void this.postState();
  }

  private async onMessage(message: Incoming): Promise<void> {
    switch (message.type) {
      case "ready":
        await this.controller.refreshKeyFlag();
        await this.postState();
        return;
      case "start":
        await this.controller.start(message.prompt ?? "", {
          type: message.target === "newFile" ? "newFile" : "cursor",
          languageId: message.languageId,
        });
        return;
      case "pause":
        this.controller.pause();
        return;
      case "resume":
        await this.controller.resume();
        return;
      case "stop":
        this.controller.stop();
        return;
      case "setSpeed":
        await this.controller.setSpeed(Number(message.charsPerSecond), message.instant === true);
        return;
      default:
        return;
    }
  }

  private async postState(): Promise<void> {
    if (!this.view) {
      return;
    }
    const snapshot: ReviewSnapshot = this.controller.snapshot();
    await this.view.webview.postMessage({
      type: "state",
      snapshot,
      provider: snapshot.provider,
      model: snapshot.model,
      hasApiKey: snapshot.hasApiKey,
      defaultLanguage: snapshot.defaultLanguage,
    });
  }
}
