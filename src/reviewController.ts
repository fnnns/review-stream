import * as vscode from "vscode";
import type { ReviewConfig } from "./config";
import { buildContinuationMessages, buildInitialMessages } from "./promptFormat";
import { errorMessage, isAbortError } from "./provider/errors";
import { MockProvider } from "./provider/mock";
import { OpenAiCompatibleProvider } from "./provider/openai";
import type { ChatMessage, LlmProvider } from "./provider/types";
import { clearApiKey, readApiKey, writeApiKey } from "./secrets";
import { StreamSanitizer } from "./session/sanitize";
import { planResume, ReviewSession } from "./session/session";
import { SpeedController, stepSpeed } from "./session/speed";
import { addSpan, applyEditToSpans, type Span, type TextEdit } from "./session/ranges";
import { ReviewStatusBar } from "./statusBar";
import { formatStatus } from "./ui/statusText";
import { persistSpeed, readWorkspaceConfig } from "./vscodeConfig";

const TICK_MS = 50;

export interface StartTarget {
  type: "cursor" | "newFile";
  languageId?: string;
}

export interface ReviewSnapshot {
  phase: ReviewSession["phase"];
  charsPerSecond: number;
  instant: boolean;
  bufferedChars: number;
  detail: string;
  provider: ReviewConfig["provider"];
  model: string;
  hasApiKey: boolean;
  defaultLanguage: string;
}

type Listener = () => void;

/**
 * Owns one generation at a time: the upstream stream, the paced buffer,
 * pause/resume, and the decoration that marks text the model inserted.
 */
export class ReviewController implements vscode.Disposable {
  private readonly session = new ReviewSession();
  private readonly speed: SpeedController;
  private readonly statusBar = new ReviewStatusBar();
  private readonly decoration: vscode.TextEditorDecorationType;
  private readonly listeners = new Set<Listener>();
  private readonly disposables: vscode.Disposable[] = [];

  private doc: vscode.TextDocument | undefined;
  private aiSpans: Span[] = [];
  private sanitizer = new StreamSanitizer({ before: "", after: "" });
  private abort: AbortController | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastTick = 0;
  private generation = 0;
  private upstreamRunning = false;
  private applying = 0;
  private pumping = false;
  private continuing = false;
  private pendingWrite: string | undefined;
  private pendingOffset = 0;
  private hasApiKey = false;
  private detail = "Open a file, write an instruction, and generate.";
  private speedTimer: ReturnType<typeof setTimeout> | undefined;
  private config: ReviewConfig;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
  ) {
    this.config = readWorkspaceConfig();
    this.speed = new SpeedController(this.config.charsPerSecond, this.config.instant);
    this.decoration = vscode.window.createTextEditorDecorationType({
      backgroundColor: new vscode.ThemeColor("reviewStream.aiBackground"),
      overviewRulerColor: new vscode.ThemeColor("reviewStream.aiBackground"),
      overviewRulerLane: vscode.OverviewRulerLane.Right,
    });
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((event) => this.onDocumentChange(event)),
      vscode.workspace.onDidCloseTextDocument((closed) => {
        if (this.doc && closed.uri.toString() === this.doc.uri.toString()) {
          this.log("Target document closed. Stopping.");
          this.stop();
        }
      }),
      vscode.window.onDidChangeVisibleTextEditors(() => this.renderDecorations()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("reviewStream")) {
          this.applyConfig(readWorkspaceConfig());
        }
      }),
    );
    this.refreshUi();
    void this.refreshKeyFlag();
  }

  onDidChange(listener: Listener): vscode.Disposable {
    this.listeners.add(listener);
    return new vscode.Disposable(() => this.listeners.delete(listener));
  }

  snapshot(): ReviewSnapshot {
    return {
      phase: this.session.phase,
      charsPerSecond: this.speed.getCharsPerSecond(),
      instant: this.speed.isInstant(),
      bufferedChars: this.session.buffer.length,
      detail: this.detail,
      provider: this.config.provider,
      model: this.config.model,
      hasApiKey: this.hasApiKey,
      defaultLanguage: this.config.newFileLanguage,
    };
  }

  async refreshKeyFlag(): Promise<void> {
    this.hasApiKey = !!(await readApiKey(this.context.secrets));
    this.refreshUi();
  }

  async promptAndStart(target: StartTarget["type"]): Promise<void> {
    const instruction = await vscode.window.showInputBox({
      title: target === "newFile" ? "Review Stream: new file" : "Review Stream: at cursor",
      prompt: "What should the model write?",
      ignoreFocusOut: true,
    });
    if (!instruction?.trim()) {
      return;
    }
    await this.start(instruction, { type: target });
  }

  async start(instruction: string, target: StartTarget): Promise<void> {
    const text = instruction.trim();
    if (!text) {
      void vscode.window.showWarningMessage("Review Stream: enter an instruction first.");
      return;
    }
    this.config = readWorkspaceConfig();
    this.applyConfig(this.config);
    if (this.config.provider === "openai" && !(await this.ensureApiKey())) {
      return;
    }
    if (this.session.phase === "streaming" || this.session.phase === "paused") {
      this.stop();
    }

    const opened = await this.openTarget(target);
    if (!opened) {
      return;
    }
    const { document, offset } = opened;
    const full = document.getText();
    this.doc = document;
    this.aiSpans = [];
    this.session.start({
      instruction: text,
      before: full.slice(0, offset),
      after: full.slice(offset),
      regionStart: offset,
    });
    this.detail = "Contacting the model.";
    this.log(`Start (${this.config.provider}/${this.config.model}) at offset ${offset}.`);
    this.refreshUi();
    const messages = buildInitialMessages({
      instruction: text,
      before: this.session.before,
      after: this.session.after,
      languageId: document.languageId,
    });
    await this.beginStream(messages, this.session.before);
  }

  pause(): void {
    if (this.session.phase !== "streaming") {
      return;
    }
    const inFlight = this.upstreamRunning;
    this.session.pause();
    if (inFlight) {
      this.session.markUpstreamAborted();
      this.abort?.abort();
    }
    this.speed.reset();
    this.detail = this.session.buffer.isEmpty()
      ? "Paused. Edit the file if you want, then resume."
      : `Paused with ${this.session.buffer.length} characters still buffered. Edit the file to discard them.`;
    this.log(this.detail);
    this.refreshUi();
  }

  async resume(): Promise<void> {
    if (this.session.phase !== "paused" || !this.doc) {
      return;
    }
    this.session.syncFromDocument(this.doc.getText());
    const plan = planResume(this.session, this.doc.languageId);
    if (plan.type === "continue") {
      this.detail = "Continuing from the current file.";
      this.log("Resume with a continuation request. Buffered text was discarded.");
      this.refreshUi();
      await this.beginStream(plan.messages, this.session.before + this.session.inserted);
      return;
    }
    if (plan.type === "drain") {
      this.detail = "Writing the text that was already buffered.";
      this.log(`Resume draining ${this.session.buffer.length} buffered characters.`);
      this.ensureTicker();
      this.refreshUi();
      return;
    }
    if (plan.type === "complete") {
      this.detail = "Nothing left to write.";
      this.refreshUi();
    }
  }

  stop(): void {
    if (this.session.phase === "idle") {
      return;
    }
    this.generation += 1;
    this.session.stop();
    this.abort?.abort();
    this.upstreamRunning = false;
    this.pendingWrite = undefined;
    this.detail = "Stopped.";
    this.log("Stopped. Unwritten buffer discarded.");
    this.refreshUi();
  }

  async togglePause(): Promise<void> {
    if (this.session.phase === "streaming") {
      this.pause();
      return;
    }
    if (this.session.phase === "paused") {
      await this.resume();
      return;
    }
    await vscode.commands.executeCommand("reviewStream.sidebar.focus");
  }

  async speedUp(): Promise<void> {
    if (this.speed.isInstant()) {
      return;
    }
    const next = stepSpeed(this.speed.getCharsPerSecond(), 1);
    await this.setSpeed(next, false);
  }

  async speedDown(): Promise<void> {
    if (this.speed.isInstant()) {
      await this.setSpeed(this.speed.getCharsPerSecond(), false);
      return;
    }
    const next = stepSpeed(this.speed.getCharsPerSecond(), -1);
    await this.setSpeed(next, false);
  }

  async toggleInstant(): Promise<void> {
    await this.setSpeed(this.speed.getCharsPerSecond(), !this.speed.isInstant());
  }

  async setSpeed(charsPerSecond: number, instant: boolean): Promise<void> {
    if (!Number.isFinite(charsPerSecond)) {
      return;
    }
    this.speed.setCharsPerSecond(charsPerSecond);
    this.speed.setInstant(instant);
    this.refreshUi();
    clearTimeout(this.speedTimer);
    this.speedTimer = setTimeout(() => {
      void persistSpeed(this.speed.getCharsPerSecond(), this.speed.isInstant());
    }, 150);
  }

  async promptForApiKey(): Promise<void> {
    const key = await vscode.window.showInputBox({
      title: "Review Stream API key",
      prompt: "Stored in VS Code Secret Storage and sent as Authorization: Bearer.",
      password: true,
      ignoreFocusOut: true,
    });
    if (!key?.trim()) {
      return;
    }
    await writeApiKey(this.context.secrets, key);
    this.hasApiKey = true;
    this.detail = "API key saved.";
    void vscode.window.showInformationMessage("Review Stream: API key saved.");
    this.refreshUi();
  }

  async forgetApiKey(): Promise<void> {
    await clearApiKey(this.context.secrets);
    this.hasApiKey = false;
    this.detail = "API key removed.";
    void vscode.window.showInformationMessage("Review Stream: API key removed.");
    this.refreshUi();
  }

  clearHighlights(): void {
    this.aiSpans = [];
    this.renderDecorations();
    this.detail = "AI highlight cleared.";
    this.refreshUi();
  }

  dispose(): void {
    this.stop();
    this.stopTicker();
    clearTimeout(this.speedTimer);
    this.statusBar.dispose();
    this.decoration.dispose();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.listeners.clear();
  }

  private async beginStream(messages: ChatMessage[], before: string): Promise<void> {
    const generation = ++this.generation;
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    this.upstreamRunning = true;
    this.session.beginUpstream();
    this.sanitizer = new StreamSanitizer({ before, after: this.session.after });
    this.speed.reset();
    this.ensureTicker();
    this.refreshUi();

    let aborted = false;
    try {
      const provider = await this.createProvider();
      if (generation !== this.generation) {
        return;
      }
      if (abort.signal.aborted || this.session.phase !== "streaming") {
        aborted = true;
      } else {
        for await (const delta of provider.stream({
          messages,
          signal: abort.signal,
          temperature: this.config.temperature,
          maxTokens: this.config.maxTokens,
        })) {
          if (generation !== this.generation || abort.signal.aborted || this.session.phase !== "streaming") {
            aborted = true;
            break;
          }
          const clean = this.sanitizer.push(delta);
          if (clean) {
            this.session.push(clean);
          }
        }
      }
      if (generation !== this.generation) {
        return;
      }
      if (
        aborted ||
        abort.signal.aborted ||
        this.session.phase === "paused" ||
        this.session.phase === "stopped"
      ) {
        this.session.markUpstreamAborted();
        return;
      }
      const tail = this.sanitizer.finish();
      if (tail && this.session.phase === "streaming") {
        this.session.push(tail);
      }
      if (this.sanitizer.leadingStripped > 0 || this.sanitizer.trailingStripped > 0) {
        this.log(
          `Stripped echoed text (leading ${this.sanitizer.leadingStripped}, trailing ${this.sanitizer.trailingStripped}).`,
        );
      }
      const remove = this.session.trimTrailingEcho(this.session.after);
      if (remove > 0) {
        await this.deleteTail(remove);
      }
      this.session.markUpstreamDone();
      this.detail = this.session.phase === "completed" ? "The model finished." : "Writing the rest of the reply.";
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      if (
        isAbortError(error) ||
        abort.signal.aborted ||
        this.session.phase === "paused" ||
        this.session.phase === "stopped"
      ) {
        this.session.markUpstreamAborted();
        return;
      }
      const message = errorMessage(error);
      this.session.fail(message);
      this.detail = message;
      this.log(`Error: ${message}`);
      this.output.show(true);
      void vscode.window.showErrorMessage(`Review Stream: ${message}`);
    } finally {
      if (generation === this.generation) {
        this.upstreamRunning = false;
        this.refreshUi();
      }
    }
  }

  private async createProvider(): Promise<LlmProvider> {
    this.config = readWorkspaceConfig();
    if (this.config.provider === "mock") {
      return new MockProvider();
    }
    const apiKey = await readApiKey(this.context.secrets);
    this.hasApiKey = !!apiKey;
    if (!apiKey) {
      throw new Error("Set an API key first (Review Stream: Set API Key).");
    }
    return new OpenAiCompatibleProvider({
      baseUrl: this.config.baseUrl,
      apiKey,
      model: this.config.model,
      timeoutMs: this.config.requestTimeoutMs,
    });
  }

  private async ensureApiKey(): Promise<boolean> {
    const key = await readApiKey(this.context.secrets);
    this.hasApiKey = !!key;
    if (key) {
      return true;
    }
    const set = "Set API Key";
    const choice = await vscode.window.showErrorMessage(
      "Review Stream needs an API key before it can call the model.",
      set,
    );
    if (choice === set) {
      await this.promptForApiKey();
    }
    return !!(await readApiKey(this.context.secrets));
  }

  private async openTarget(
    target: StartTarget,
  ): Promise<{ document: vscode.TextDocument; offset: number } | undefined> {
    if (target.type === "newFile") {
      const language = target.languageId?.trim() || this.config.newFileLanguage;
      const document = await vscode.workspace.openTextDocument({ language, content: "" });
      await vscode.window.showTextDocument(document);
      return { document, offset: 0 };
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage("Review Stream: open a file, or generate into a new file.");
      return undefined;
    }
    return { document: editor.document, offset: editor.document.offsetAt(editor.selection.active) };
  }

  private ensureTicker(): void {
    if (this.timer) {
      return;
    }
    this.lastTick = Date.now();
    this.timer = setInterval(() => {
      void this.onTick();
    }, TICK_MS);
  }

  private stopTicker(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.speed.reset();
  }

  private async onTick(): Promise<void> {
    if (this.session.phase !== "streaming") {
      this.lastTick = Date.now();
      if (
        this.session.phase === "completed" ||
        this.session.phase === "stopped" ||
        this.session.phase === "error" ||
        this.session.phase === "idle"
      ) {
        this.stopTicker();
      }
      return;
    }
    if (!this.pumping) {
      const now = Date.now();
      const elapsed = now - this.lastTick;
      this.lastTick = now;
      const allowance = this.speed.isInstant() ? Number.POSITIVE_INFINITY : this.speed.allowance(elapsed);
      if (allowance > 0) {
        await this.pump(allowance);
      }
    }
    if (
      this.session.phase === "streaming" &&
      this.session.buffer.isEmpty() &&
      !this.upstreamRunning &&
      !this.continuing
    ) {
      if (this.session.upstreamDone && !this.session.upstreamAborted) {
        this.session.completeIfDrained();
        this.detail = "The model finished.";
      } else if (this.session.upstreamAborted && this.doc) {
        this.continuing = true;
        void this.continueAfterDrain().finally(() => {
          this.continuing = false;
        });
      }
    }
    this.refreshUi();
  }

  private async continueAfterDrain(): Promise<void> {
    if (!this.doc || this.session.phase !== "streaming" || this.session.userEdited) {
      return;
    }
    this.session.syncFromDocument(this.doc.getText());
    this.detail = "Buffered text is written. Asking the model to continue.";
    this.log("Buffer drained after pause. Requesting a continuation.");
    this.refreshUi();
    const messages = buildContinuationMessages({
      ...this.session.cursorContext(),
      languageId: this.doc.languageId,
    });
    await this.beginStream(messages, this.session.before + this.session.inserted);
  }

  private async pump(maxUnits: number): Promise<void> {
    if (this.pumping || !this.doc) {
      return;
    }
    this.pumping = true;
    try {
      while (this.session.phase === "streaming" && !this.session.userEdited) {
        const text = this.session.take(maxUnits);
        if (!text) {
          break;
        }
        if (this.session.phase !== "streaming" || this.session.userEdited) {
          this.session.giveBack(text);
          break;
        }
        try {
          await this.writeChunk(text);
        } catch (error) {
          this.session.fail(errorMessage(error));
          this.detail = errorMessage(error);
          this.log(`Write failed: ${this.detail}`);
          break;
        }
        if (!Number.isFinite(maxUnits) && this.session.phase === "streaming" && !this.session.userEdited) {
          continue;
        }
        break;
      }
      this.renderDecorations();
    } finally {
      this.pumping = false;
    }
  }

  private async writeChunk(text: string): Promise<void> {
    const offset = this.session.regionEnd;
    this.pendingWrite = text;
    this.pendingOffset = offset;
    try {
      await this.insertAt(offset, text);
    } catch (error) {
      if (this.pendingWrite === text) {
        this.pendingWrite = undefined;
        this.session.giveBack(text);
      }
      throw error;
    }
    if (this.pendingWrite === text) {
      this.accountWrite(text);
    }
  }

  private accountWrite(text: string): void {
    const at = this.session.commit(text);
    this.aiSpans = addSpan(this.aiSpans, { start: at, end: at + text.length });
    this.pendingWrite = undefined;
  }

  private async insertAt(offset: number, text: string): Promise<void> {
    const document = this.doc;
    if (!document) {
      throw new Error("The target document is no longer open.");
    }
    const safe = Math.max(0, Math.min(offset, document.getText().length));
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, document.positionAt(safe), text);
    this.applying += 1;
    try {
      const applied = await vscode.workspace.applyEdit(edit);
      if (!applied) {
        throw new Error("The editor rejected the insertion.");
      }
    } finally {
      this.applying -= 1;
    }
  }

  private async deleteTail(length: number): Promise<void> {
    const document = this.doc;
    if (!document || length <= 0) {
      return;
    }
    const start = this.session.regionEnd;
    const edit = new vscode.WorkspaceEdit();
    edit.delete(
      document.uri,
      new vscode.Range(document.positionAt(start), document.positionAt(Math.min(document.getText().length, start + length))),
    );
    this.applying += 1;
    try {
      const applied = await vscode.workspace.applyEdit(edit);
      if (!applied) {
        throw new Error("The editor rejected a correction of echoed text.");
      }
    } finally {
      this.applying -= 1;
    }
    this.aiSpans = applyEditToSpans(this.aiSpans, { start, end: start + length, insertedLength: 0 });
    this.renderDecorations();
  }

  private onDocumentChange(event: vscode.TextDocumentChangeEvent): void {
    if (!this.doc || event.document.uri.toString() !== this.doc.uri.toString()) {
      return;
    }
    if (event.contentChanges.length === 0) {
      return;
    }
    let changes = [...event.contentChanges];
    if (this.pendingWrite) {
      const pending = this.pendingWrite;
      const match = changes.findIndex(
        (change) =>
          change.rangeLength === 0 &&
          change.text === pending &&
          (change.rangeOffset === this.pendingOffset || change.rangeOffset === this.session.regionEnd),
      );
      const loose =
        match === -1 && this.applying > 0
          ? changes.findIndex((change) => change.rangeLength === 0 && change.text === pending)
          : -1;
      const index = match !== -1 ? match : loose;
      if (index !== -1) {
        changes.splice(index, 1);
        this.accountWrite(pending);
      }
    }
    // Our own applyEdit is still on the stack. Never treat that event as a user edit.
    if (this.applying > 0 || changes.length === 0) {
      return;
    }
    if (this.session.phase !== "streaming" && this.session.phase !== "paused") {
      return;
    }
    const edits: TextEdit[] = changes
      .map((change) => ({
        start: change.rangeOffset,
        end: change.rangeOffset + change.rangeLength,
        insertedLength: change.text.length,
      }))
      .sort((a, b) => b.start - a.start);
    for (const edit of edits) {
      this.aiSpans = applyEditToSpans(this.aiSpans, edit);
    }
    const dropped = this.session.applyUserEdits(edits);
    this.session.syncFromDocument(event.document.getText());
    this.abort?.abort();
    this.detail =
      dropped > 0
        ? `Paused. Discarded ${dropped} buffered characters. Resume continues from your edits.`
        : "Paused. Resume continues from your edits.";
    this.log(this.detail);
    this.renderDecorations();
    this.refreshUi();
  }

  private renderDecorations(): void {
    if (!this.doc) {
      return;
    }
    const document = this.doc;
    const ranges = this.aiSpans.map(
      (span) => new vscode.Range(document.positionAt(span.start), document.positionAt(span.end)),
    );
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.toString() === document.uri.toString()) {
        editor.setDecorations(this.decoration, ranges);
      }
    }
  }

  private applyConfig(config: ReviewConfig): void {
    this.config = config;
    this.speed.setCharsPerSecond(config.charsPerSecond);
    this.speed.setInstant(config.instant);
    this.refreshUi();
  }

  private refreshUi(): void {
    const snap = this.snapshot();
    const formatted = formatStatus(snap);
    this.statusBar.update(formatted.text, snap.detail ? `${formatted.tooltip} ${snap.detail}` : formatted.tooltip);
    for (const listener of this.listeners) {
      listener();
    }
  }

  private log(line: string): void {
    const stamp = new Date().toISOString();
    this.output.appendLine(`[${stamp}] ${line}`);
  }
}
