import { describe, expect, it } from "vitest";
import {
  decideLeadingEcho,
  hasExtensibleOverlap,
  longestSuffixPrefix,
  stripTrailingOverlap,
} from "../src/session/echo";
import { StreamSanitizer } from "../src/session/sanitize";

function feed(sanitizer: StreamSanitizer, text: string, size = 1): string {
  let out = "";
  for (let index = 0; index < text.length; index += size) {
    out += sanitizer.push(text.slice(index, index + size));
  }
  out += sanitizer.finish();
  return out;
}

describe("longestSuffixPrefix", () => {
  it("finds a shared edge and ignores unrelated text", () => {
    expect(longestSuffixPrefix("abcXYZ", "XYZ123")).toBe(3);
    expect(longestSuffixPrefix("abc", "xyz")).toBe(0);
    expect(longestSuffixPrefix("", "abc")).toBe(0);
    expect(longestSuffixPrefix("hello", "hello world")).toBe(5);
  });
});

describe("hasExtensibleOverlap", () => {
  it("is true only when some longer suffix still starts with the buffer", () => {
    expect(hasExtensibleOverlap("xyzHELLOworld", "HELLO")).toBe(true);
    expect(hasExtensibleOverlap("xyzHELLO", "HELLO")).toBe(false);
    expect(hasExtensibleOverlap("abc", "")).toBe(false);
    expect(hasExtensibleOverlap("abc", "abcd")).toBe(false);
  });
});

describe("decideLeadingEcho", () => {
  it("emits text that does not repeat the prefix", () => {
    expect(decideLeadingEcho("const a = 1;\n", "const b = 2;\n")).toEqual({
      kind: "emit",
      text: "const b = 2;\n",
      stripped: 0,
    });
  });

  it("holds while the reply is still a copy of the prefix", () => {
    expect(decideLeadingEcho("function ping() {\n", "function")).toEqual({ kind: "hold" });
  });

  it("strips a completed copy of the prefix and keeps the new tail", () => {
    const before = "function ping() {\n";
    const decision = decideLeadingEcho(before, `${before}  return 1;\n}`);
    expect(decision).toEqual({ kind: "emit", text: "  return 1;\n}", stripped: before.length });
  });

  it("strips a long suffix echo once the reply diverges", () => {
    const before = "prefix-hello!!!!";
    const decision = decideLeadingEcho(before, "hello!!!! more");
    expect(decision).toEqual({ kind: "emit", text: " more", stripped: 9 });
  });

  it("keeps a short accidental suffix", () => {
    const decision = decideLeadingEcho("value", "value = 1");
    expect(decision).toEqual({ kind: "emit", text: "value = 1", stripped: 0 });
  });

  it("drops a pure echo when the stream ends", () => {
    const before = "already written";
    expect(decideLeadingEcho(before, before, 8, 8000, true)).toEqual({
      kind: "emit",
      text: "",
      stripped: before.length,
    });
  });
});

describe("stripTrailingOverlap", () => {
  it("removes a suffix that repeats the text after the cursor", () => {
    const after = "\n  return a + b;\n}\n";
    const text = "a: number, b: number) {\n  return a + b;\n}\n";
    expect(stripTrailingOverlap(after, text)).toBe("a: number, b: number) {");
  });

  it("keeps a short coincidence", () => {
    expect(stripTrailingOverlap("}", "value }")).toBe("value }");
  });
});

describe("StreamSanitizer", () => {
  it("streams ordinary code through unchanged", () => {
    const sanitizer = new StreamSanitizer({ before: "const a = 1;\n", after: "" });
    expect(feed(sanitizer, "const b = 2;\n")).toBe("const b = 2;\n");
  });

  it("strips a prefix echo that arrives one character at a time", () => {
    const before = "export function ready() {\n  return true;\n}\n";
    const novel = "export function next() {\n  return false;\n}\n";
    const sanitizer = new StreamSanitizer({ before, after: "" });
    expect(feed(sanitizer, before + novel)).toBe(novel);
    expect(sanitizer.leadingStripped).toBe(before.length);
  });

  it("strips a tagged fence and a continuation preamble", () => {
    const sanitizer = new StreamSanitizer({ before: "", after: "" });
    const raw = "Here's the continuation:\n```typescript\nconst n = 1;\n```";
    expect(feed(sanitizer, raw, 4)).toBe("const n = 1;");
  });

  it("leaves a bare markdown fence in place", () => {
    const sanitizer = new StreamSanitizer({ before: "", after: "" });
    expect(feed(sanitizer, "```\n# Title\n```\n")).toBe("```\n# Title\n```\n");
  });

  it("strips text after the cursor that the model repeated at the end", () => {
    const after = "existing suffix line\n";
    const sanitizer = new StreamSanitizer({ before: "", after });
    expect(feed(sanitizer, `const added = true;\n${after}`)).toBe("const added = true;\n");
    expect(sanitizer.trailingStripped).toBe(after.length);
  });
});
