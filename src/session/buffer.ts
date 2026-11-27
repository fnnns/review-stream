/**
 * Queue of model text that has been received but not yet written into the editor.
 * Offsets are UTF-16 code units, matching VS Code document offsets.
 * Takes never split a surrogate pair or a CRLF linebreak.
 */
export class TextBuffer {
  private text = "";

  push(chunk: string): void {
    if (chunk) {
      this.text += chunk;
    }
  }

  prepend(chunk: string): void {
    if (chunk) {
      this.text = chunk + this.text;
    }
  }

  get length(): number {
    return this.text.length;
  }

  isEmpty(): boolean {
    return this.text.length === 0;
  }

  peek(): string {
    return this.text;
  }

  /** Remove and return up to `maxUnits` UTF-16 code units. */
  take(maxUnits: number): string {
    const { taken, rest } = takeUnits(this.text, maxUnits);
    this.text = rest;
    return taken;
  }

  /** Drop everything not yet written. Returns how many units were dropped. */
  discard(): number {
    const dropped = this.text.length;
    this.text = "";
    return dropped;
  }

  reset(text: string): void {
    this.text = text;
  }
}

/**
 * Take up to `maxUnits` code units from the front of `text`.
 * A request of at least 1 unit that would split a pair or CRLF takes the whole unit,
 * so a 1-unit budget cannot stall forever on an emoji.
 */
export function takeUnits(text: string, maxUnits: number): { taken: string; rest: string } {
  if (!text || maxUnits <= 0) {
    return { taken: "", rest: text };
  }
  if (!Number.isFinite(maxUnits) || maxUnits >= text.length) {
    return { taken: text, rest: "" };
  }

  let end = Math.min(text.length, Math.floor(maxUnits));
  if (splitsSurrogate(text, end) || splitsCrlf(text, end)) {
    end -= 1;
  }
  if (end <= 0) {
    if (isHighSurrogate(text.charCodeAt(0)) && text.length >= 2 && isLowSurrogate(text.charCodeAt(1))) {
      end = 2;
    } else if (text.startsWith("\r\n")) {
      end = 2;
    } else {
      end = 1;
    }
  }
  return { taken: text.slice(0, end), rest: text.slice(end) };
}

function splitsSurrogate(text: string, end: number): boolean {
  if (end <= 0 || end >= text.length) {
    return false;
  }
  return isHighSurrogate(text.charCodeAt(end - 1)) && isLowSurrogate(text.charCodeAt(end));
}

function splitsCrlf(text: string, end: number): boolean {
  return end > 0 && end < text.length && text[end - 1] === "\r" && text[end] === "\n";
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}
