import * as vscode from "vscode";
import { ReviewController } from "./reviewController";
import { ReviewViewProvider } from "./webviewView";

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Review Stream");
  const controller = new ReviewController(context, output);
  const sidebar = new ReviewViewProvider(controller);

  context.subscriptions.push(
    output,
    controller,
    vscode.window.registerWebviewViewProvider("reviewStream.sidebar", sidebar),
    vscode.commands.registerCommand("reviewStream.start", () => controller.promptAndStart("cursor")),
    vscode.commands.registerCommand("reviewStream.startInNewFile", () => controller.promptAndStart("newFile")),
    vscode.commands.registerCommand("reviewStream.togglePause", () => controller.togglePause()),
    vscode.commands.registerCommand("reviewStream.pause", () => controller.pause()),
    vscode.commands.registerCommand("reviewStream.resume", () => controller.resume()),
    vscode.commands.registerCommand("reviewStream.stop", () => controller.stop()),
    vscode.commands.registerCommand("reviewStream.speedUp", () => controller.speedUp()),
    vscode.commands.registerCommand("reviewStream.speedDown", () => controller.speedDown()),
    vscode.commands.registerCommand("reviewStream.toggleInstant", () => controller.toggleInstant()),
    vscode.commands.registerCommand("reviewStream.setApiKey", () => controller.promptForApiKey()),
    vscode.commands.registerCommand("reviewStream.clearApiKey", () => controller.forgetApiKey()),
    vscode.commands.registerCommand("reviewStream.clearHighlights", () => controller.clearHighlights()),
    vscode.commands.registerCommand("reviewStream.showOutput", () => output.show()),
    vscode.commands.registerCommand("reviewStream.showGraph", () => controller.showGraph()),
    vscode.commands.registerCommand("reviewStream.rescanWorkspace", () => controller.rescanWorkspace()),
    vscode.commands.registerCommand("reviewStream.reviewRisks", () => controller.runLlmRiskReview()),
  );
}

export function deactivate(): void {
  // Disposables registered in activate stop the active stream.
}
