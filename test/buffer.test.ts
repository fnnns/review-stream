import { describe, expect, it } from "vitest";
import { takeUnits, TextBuffer } from "../src/session/buffer";

describe("takeUnits", () => {
  it("returns nothing when the budget is empty", () => {
    expect(takeUnits("abc", 0)).toEqual({ taken: "", rest: "abc" });
    expect(takeUnits("abc", -3)).toEqual({ taken: "", rest: "abc" });
  });

  it("takes a prefix and leaves the rest", () => {
    expect(takeUnits("abcdef", 2)).toEqual({ taken: "ab", rest: "cdef" });
  });

  it("takes everything when the budget is infinite or larger than the text", () => {
    expect(takeUnits("abc", Number.POSITIVE_INFINITY)).toEqual({ taken: "abc", rest: "" });
    expect(takeUnits("abc", 10)).toEqual({ taken: "abc", rest: "" });
  });

  it("does not split a CRLF pair", () => {
    expect(takeUnits("a\r\nb", 2)).toEqual({ taken: "a", rest: "\r\nb" });
    expect(takeUnits("\r\nb", 1)).toEqual({ taken: "\r\n", rest: "b" });
  });

  it("does not split a surrogate pair", () => {
    const emoji = "👍";
    expect(emoji.length).toBe(2);
    expect(takeUnits(`a${emoji}b`, 2)).toEqual({ taken: "a", rest: `${emoji}b` });
    expect(takeUnits(emoji, 1)).toEqual({ taken: emoji, rest: "" });
  });
});

describe("TextBuffer", () => {
  it("queues chunks and drains them in order", () => {
    const buffer = new TextBuffer();
    buffer.push("hello");
    buffer.push(" world");
    expect(buffer.length).toBe(11);
    expect(buffer.take(5)).toBe("hello");
    expect(buffer.peek()).toBe(" world");
    expect(buffer.take(100)).toBe(" world");
    expect(buffer.isEmpty()).toBe(true);
  });

  it("discards unwritten text and reports how much was dropped", () => {
    const buffer = new TextBuffer();
    buffer.push("pending");
    expect(buffer.discard()).toBe(7);
    expect(buffer.isEmpty()).toBe(true);
    expect(buffer.discard()).toBe(0);
  });

  it("can put text back in front after a failed write", () => {
    const buffer = new TextBuffer();
    buffer.push("yz");
    const taken = buffer.take(2);
    buffer.prepend(taken);
    buffer.prepend("x");
    expect(buffer.peek()).toBe("xyz");
  });

  it("replaces its contents on reset", () => {
    const buffer = new TextBuffer();
    buffer.push("old");
    buffer.reset("new");
    expect(buffer.peek()).toBe("new");
  });
});
