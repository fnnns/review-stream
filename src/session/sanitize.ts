import { decideLeadingEcho, DEFAULT_MIN_ECHO, stripTrailingOverlap } from "./echo";

/** How much of a possible copy of `after` we keep back until the stream ends. */
const TRAILING_HOLD = 240;

const PREAMBLE_RE =
  /^(?:continuation|here(?:'|’)s the continuation|here is the continuation)\s*:?\s*\n+/i;
/** A fenced wrapper with a language tag (` ```ts `). A bare ``` is left alone so Markdown stays intact. */
const OPEN_FENCE_RE = /^```[\w.+#\-]+$/;
const MAX_HOLD = 200_000;

export interface SanitizerOptions {
  /** File text before the insertion cursor. Echoes of this are stripped. */
  before: string;
  /** File text after the insertion cursor. A copied suffix is stripped on finish. */
  after: string;
  minEcho?: number;
}

/**
 * Streaming filter in front of the speed buffer.
 *
 * Models often repeat the prefix they were shown, wrap the answer in a fence,
 * or add a one-line preamble. This holds the start of the stream until it can
 * tell those apart from real new text, then lets the rest through.
 */
export class StreamSanitizer {
  private held = "";
  private pendingTail = "";
  private leadingDone = false;
  private artifactsChecked = false;
  private openedFence = false;
  readonly before: string;
  readonly after: string;
  readonly minEcho: number;
  leadingStripped = 0;
  trailingStripped = 0;

  constructor(options: SanitizerOptions) {
    this.before = options.before;
    this.after = options.after;
    this.minEcho = options.minEcho ?? DEFAULT_MIN_ECHO;
  }

  push(chunk: string): string {
    if (!chunk) {
      return "";
    }
    if (this.leadingDone) {
      return this.release(chunk);
    }
    this.held += chunk;
    return this.drain(false);
  }

  finish(): string {
    const head = this.leadingDone ? "" : this.drain(true);
    return head + this.flush();
  }

  private drain(finishing: boolean): string {
    const force = finishing || this.held.length > MAX_HOLD;
    if (!this.prepareArtifacts(force) && !finishing) {
      return "";
    }
    const decision = decideLeadingEcho(this.before, this.held, this.minEcho, 8000, force);
    if (decision.kind === "hold") {
      return "";
    }
    this.leadingDone = true;
    this.leadingStripped += decision.stripped;
    this.held = "";
    return this.release(decision.text);
  }

  /**
   * @returns false when the buffer might still be an unfinished fence or preamble
   * and the caller should wait for more tokens.
   */
  private prepareArtifacts(finishing: boolean): boolean {
    if (this.artifactsChecked) {
      return true;
    }
    if (!finishing && mightBeArtifactPrefix(this.held)) {
      return false;
    }
    const stripped = stripLeadingArtifacts(this.held);
    // The preamble can be removed while the fence line is still incomplete.
    if (!finishing && !stripped.openedFence && mightBeArtifactPrefix(stripped.text)) {
      this.held = stripped.text;
      return false;
    }
    if (stripped.openedFence) {
      this.openedFence = true;
    }
    this.held = stripped.text;
    this.artifactsChecked = true;
    return true;
  }

  /**
   * Hold back a short tail so a closing fence, or a copy of the text after the
   * cursor, can still be removed when the stream ends.
   */
  private release(text: string): string {
    this.pendingTail += text;
    const hold = Math.max(this.openedFence ? 4 : 0, Math.min(this.after.length, TRAILING_HOLD));
    if (hold === 0 || this.pendingTail.length <= hold) {
      return "";
    }
    const cut = this.pendingTail.length - hold;
    const ready = this.pendingTail.slice(0, cut);
    this.pendingTail = this.pendingTail.slice(cut);
    return ready;
  }

  private flush(): string {
    let tail = this.pendingTail;
    this.pendingTail = "";
    if (this.openedFence) {
      tail = tail.replace(/\n?```[ \t]*$/, "");
    }
    const stripped = stripTrailingOverlap(this.after, tail, this.minEcho);
    this.trailingStripped += tail.length - stripped.length;
    return stripped;
  }
}

export function mightBeArtifactPrefix(text: string): boolean {
  if (!text) {
    return true;
  }
  const lower = text.toLowerCase();
  const heads = [
    "```",
    "continuation",
    "here's the continuation:",
    "here’s the continuation:",
    "here is the continuation:",
  ];
  if (heads.some((head) => head.startsWith(lower) && head !== lower)) {
    return true;
  }
  if (/^(?:continuation|here(?:'|’)s the continuation|here is the continuation)\s*:?\s*$/i.test(text)) {
    return true;
  }
  if (text.startsWith("```") && !text.includes("\n") && text.length < 48) {
    return true;
  }
  return false;
}

export function stripLeadingArtifacts(text: string): { text: string; openedFence: boolean } {
  let next = text.replace(/^\uFEFF/, "");
  next = next.replace(PREAMBLE_RE, "");
  let openedFence = false;
  if (next.startsWith("```")) {
    const newline = next.indexOf("\n");
    if (newline !== -1) {
      const first = next.slice(0, newline).trim();
      if (OPEN_FENCE_RE.test(first)) {
        openedFence = true;
        next = next.slice(newline + 1);
      }
    }
  }
  return { text: next, openedFence };
}
