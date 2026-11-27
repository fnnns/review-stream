import { buildContinuationMessages, type PromptContext } from "../promptFormat";
import { TextBuffer } from "./buffer";
import { stripTrailingOverlap } from "./echo";
import { mapRange, type TextEdit } from "./ranges";

export type SessionPhase = "idle" | "streaming" | "paused" | "stopped" | "completed" | "error";

export interface SessionStart {
  instruction: string;
  before: string;
  after: string;
  regionStart: number;
}

export type ResumePlan =
  | { type: "idle" }
  | { type: "complete" }
  | { type: "drain" }
  | { type: "continue"; messages: ReturnType<typeof buildContinuationMessages> };

/**
 * Pure state of one review generation.
 * The VS Code layer applies the text this session releases and reports user edits back.
 */
export class ReviewSession {
  phase: SessionPhase = "idle";
  instruction = "";
  before = "";
  /** Text currently inside the generated region (may include user edits after a sync). */
  inserted = "";
  after = "";
  regionStart = 0;
  regionEnd = 0;
  /** Set when the user changes the document. Cleared once resume consumes it. */
  userEdited = false;
  upstreamDone = false;
  upstreamAborted = false;
  error: string | undefined;
  /** Characters dropped the last time the buffer was discarded. */
  lastDiscarded = 0;

  readonly buffer = new TextBuffer();
  /** Text written to the editor since the last user edit. Safe to trim. */
  private flushed = "";

  start(input: SessionStart): void {
    this.phase = "streaming";
    this.instruction = input.instruction;
    this.before = input.before;
    this.inserted = "";
    this.after = input.after;
    this.regionStart = input.regionStart;
    this.regionEnd = input.regionStart;
    this.userEdited = false;
    this.upstreamDone = false;
    this.upstreamAborted = false;
    this.error = undefined;
    this.lastDiscarded = 0;
    this.flushed = "";
    this.buffer.discard();
  }

  beginUpstream(): void {
    this.upstreamDone = false;
    this.upstreamAborted = false;
    if (this.phase !== "stopped") {
      this.phase = "streaming";
    }
  }

  push(text: string): void {
    if (!text || this.phase !== "streaming") {
      return;
    }
    this.buffer.push(text);
  }

  /** Pull text that should be written. Does not advance the region until `commit`. */
  take(maxUnits: number): string {
    if (this.phase !== "streaming") {
      return "";
    }
    return this.buffer.take(maxUnits);
  }

  giveBack(text: string): void {
    this.buffer.prepend(text);
  }

  /** Record a successful editor insertion at the current region end. */
  commit(text: string): number {
    const at = this.regionEnd;
    this.regionEnd += text.length;
    this.inserted += text;
    this.flushed += text;
    return at;
  }

  pause(): boolean {
    if (this.phase !== "streaming") {
      return false;
    }
    this.phase = "paused";
    return true;
  }

  markUpstreamDone(): void {
    this.upstreamDone = true;
    this.upstreamAborted = false;
    this.completeIfDrained();
  }

  markUpstreamAborted(): void {
    this.upstreamAborted = true;
    this.upstreamDone = false;
  }

  completeIfDrained(): boolean {
    if (this.phase === "streaming" && this.upstreamDone && !this.upstreamAborted && this.buffer.isEmpty()) {
      this.phase = "completed";
      return true;
    }
    return false;
  }

  stop(): void {
    if (this.phase === "idle" || this.phase === "stopped") {
      this.phase = "stopped";
      return;
    }
    this.phase = "stopped";
    this.lastDiscarded = this.buffer.discard();
    this.upstreamAborted = true;
  }

  fail(message: string): void {
    this.phase = "error";
    this.error = message;
    this.lastDiscarded = this.buffer.discard();
  }

  /**
   * Apply user edits. Edits use coordinates from before each edit and must be
   * ordered from the end of the document toward the start (VS Code's order).
   * Any user edit discards text that was buffered but not written, and pauses
   * an in-flight stream so generation restarts from the edited document.
   */
  applyUserEdits(edits: TextEdit[]): number {
    const sorted = [...edits].sort((a, b) => b.start - a.start);
    for (const edit of sorted) {
      const mapped = mapRange(this.regionStart, this.regionEnd, edit);
      this.regionStart = mapped.start;
      this.regionEnd = mapped.end;
    }
    this.lastDiscarded = this.buffer.discard();
    this.flushed = "";
    this.userEdited = true;
    if (this.phase === "streaming") {
      this.phase = "paused";
    }
    return this.lastDiscarded;
  }

  /** Replace the cached slices with the live document, using the tracked region. */
  syncFromDocument(documentText: string): void {
    const start = clamp(this.regionStart, 0, documentText.length);
    const end = clamp(this.regionEnd, start, documentText.length);
    this.regionStart = start;
    this.regionEnd = end;
    this.before = documentText.slice(0, start);
    this.inserted = documentText.slice(start, end);
    this.after = documentText.slice(end);
  }

  /**
   * Drop a suffix of flushed + buffered text that repeats `after`.
   * Returns how many already-written characters the editor should delete.
   */
  trimTrailingEcho(after: string): number {
    if (!after || this.userEdited) {
      return 0;
    }
    const pending = this.buffer.peek();
    const combined = this.flushed + pending;
    const stripped = stripTrailingOverlap(after, combined);
    if (stripped === combined) {
      return 0;
    }
    if (stripped.length >= this.flushed.length) {
      this.buffer.reset(stripped.slice(this.flushed.length));
      return 0;
    }
    const remove = this.flushed.length - stripped.length;
    this.flushed = this.flushed.slice(0, stripped.length);
    this.buffer.reset("");
    this.inserted = this.inserted.slice(0, Math.max(0, this.inserted.length - remove));
    this.regionEnd = Math.max(this.regionStart, this.regionEnd - remove);
    return remove;
  }

  cursorContext(): PromptContext {
    return {
      instruction: this.instruction,
      before: this.before + this.inserted,
      after: this.after,
    };
  }
}

export function planResume(session: ReviewSession, languageId?: string): ResumePlan {
  if (session.phase !== "paused") {
    return { type: "idle" };
  }
  if (session.userEdited) {
    session.buffer.discard();
    session.userEdited = false;
    session.phase = "streaming";
    return {
      type: "continue",
      messages: buildContinuationMessages({ ...session.cursorContext(), languageId }),
    };
  }
  if (!session.buffer.isEmpty()) {
    session.phase = "streaming";
    return { type: "drain" };
  }
  if (session.upstreamDone && !session.upstreamAborted) {
    session.phase = "completed";
    return { type: "complete" };
  }
  session.phase = "streaming";
  return {
    type: "continue",
    messages: buildContinuationMessages({ ...session.cursorContext(), languageId }),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
