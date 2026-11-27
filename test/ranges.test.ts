import { describe, expect, it } from "vitest";
import { addSpan, applyEditToSpans, mapOffset, mapRange, type TextEdit } from "../src/session/ranges";

describe("mapOffset", () => {
  it("shifts offsets when the edit is strictly before them", () => {
    const edit: TextEdit = { start: 0, end: 0, insertedLength: 2 };
    expect(mapOffset(10, edit, "left")).toBe(12);
    expect(mapOffset(10, edit, "right")).toBe(12);
  });

  it("leaves offsets alone when the edit is strictly after them", () => {
    const edit: TextEdit = { start: 20, end: 24, insertedLength: 0 };
    expect(mapOffset(10, edit, "left")).toBe(10);
    expect(mapOffset(10, edit, "right")).toBe(10);
  });

  it("keeps an insertion at the start of a range outside it", () => {
    const edit: TextEdit = { start: 10, end: 10, insertedLength: 3 };
    expect(mapOffset(10, edit, "left")).toBe(10);
    expect(mapOffset(10, edit, "right")).toBe(13);
  });

  it("lands inside a deletion on the correct side", () => {
    const edit: TextEdit = { start: 10, end: 20, insertedLength: 0 };
    expect(mapOffset(15, edit, "left")).toBe(10);
    expect(mapOffset(15, edit, "right")).toBe(10);
    expect(mapOffset(20, edit, "right")).toBe(10);
  });
});

describe("mapRange", () => {
  it("tracks a region through an insertion in the middle", () => {
    const mapped = mapRange(10, 20, { start: 12, end: 12, insertedLength: 4 });
    expect(mapped).toMatchObject({ start: 10, end: 24, overlapsContent: true });
  });

  it("collapses a region that was deleted", () => {
    const mapped = mapRange(10, 20, { start: 10, end: 20, insertedLength: 0 });
    expect(mapped.start).toBe(10);
    expect(mapped.end).toBe(10);
    expect(mapped.overlapsContent).toBe(true);
  });

  it("does not treat typing at the end as an overlap of the interior", () => {
    const mapped = mapRange(10, 20, { start: 20, end: 20, insertedLength: 1 });
    expect(mapped).toMatchObject({ start: 10, end: 21, overlapsContent: false });
  });
});

describe("AI spans", () => {
  it("splits a span where the user types and shifts the tail", () => {
    const spans = applyEditToSpans([{ start: 0, end: 10 }], { start: 4, end: 4, insertedLength: 3 });
    expect(spans).toEqual([
      { start: 0, end: 4 },
      { start: 7, end: 13 },
    ]);
  });

  it("drops a deleted middle and merges the untouched sides", () => {
    const spans = applyEditToSpans([{ start: 0, end: 10 }], { start: 4, end: 8, insertedLength: 0 });
    expect(spans).toEqual([{ start: 0, end: 6 }]);
  });

  it("merges adjacent insertions from the model", () => {
    expect(addSpan([{ start: 0, end: 5 }], { start: 5, end: 9 })).toEqual([{ start: 0, end: 9 }]);
  });

  it("applies two edits from the end of the document toward the start", () => {
    let spans = [{ start: 0, end: 30 }];
    const later = { start: 20, end: 20, insertedLength: 1 };
    const earlier = { start: 5, end: 5, insertedLength: 1 };
    spans = applyEditToSpans(spans, later);
    spans = applyEditToSpans(spans, earlier);
    expect(spans).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 21 },
      { start: 22, end: 32 },
    ]);
  });
});
