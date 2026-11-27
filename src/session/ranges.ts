export interface Span {
  start: number;
  end: number;
}

export interface TextEdit {
  /** Inclusive start offset of the replaced range, in the document before this edit. */
  start: number;
  /** Exclusive end offset of the replaced range. Equal to `start` for a pure insertion. */
  end: number;
  insertedLength: number;
}

/**
 * Map an offset through an edit.
 * Left gravity keeps an insertion at the offset outside a following range.
 * Right gravity pulls an insertion at the offset into the preceding range,
 * which is what we want for the continuation cursor.
 */
export function mapOffset(pos: number, edit: TextEdit, gravity: "left" | "right"): number {
  const removed = edit.end - edit.start;
  const delta = edit.insertedLength - removed;
  if (gravity === "left") {
    if (edit.end < pos || (edit.end === pos && edit.start !== edit.end)) {
      return pos + delta;
    }
    if (edit.start >= pos) {
      return pos;
    }
    return edit.start;
  }
  if (edit.end <= pos) {
    return pos + delta;
  }
  if (edit.start >= pos) {
    return pos;
  }
  return edit.start + edit.insertedLength;
}

export function mapRange(
  start: number,
  end: number,
  edit: TextEdit,
): { start: number; end: number; overlapsContent: boolean } {
  const nextStart = mapOffset(start, edit, "left");
  const nextEnd = mapOffset(end, edit, "right");
  const overlapsContent = edit.end > start && edit.start < end;
  return {
    start: Math.min(nextStart, nextEnd),
    end: Math.max(nextStart, nextEnd),
    overlapsContent,
  };
}

export function mergeSpans(spans: Span[]): Span[] {
  const sorted = spans
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Span[] = [];
  for (const span of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && span.start <= previous.end) {
      previous.end = Math.max(previous.end, span.end);
    } else {
      merged.push({ start: span.start, end: span.end });
    }
  }
  return merged;
}

export function addSpan(spans: Span[], span: Span): Span[] {
  return mergeSpans([...spans, span]);
}

/**
 * Shift AI spans through a user edit. Text the user inserted is not AI-written,
 * so an edit inside a span splits it and drops the replaced portion.
 * Apply edits from the end of the document toward the start.
 */
export function applyEditToSpans(spans: Span[], edit: TextEdit): Span[] {
  const removed = edit.end - edit.start;
  const delta = edit.insertedLength - removed;
  const next: Span[] = [];
  for (const span of spans) {
    if (edit.end <= span.start) {
      next.push({ start: span.start + delta, end: span.end + delta });
      continue;
    }
    if (edit.start >= span.end) {
      next.push(span);
      continue;
    }
    if (edit.start > span.start) {
      next.push({ start: span.start, end: edit.start });
    }
    if (edit.end < span.end) {
      const rightStart = edit.start + edit.insertedLength;
      const rightEnd = span.end + delta;
      if (rightEnd > rightStart) {
        next.push({ start: rightStart, end: rightEnd });
      }
    }
  }
  return mergeSpans(next);
}
