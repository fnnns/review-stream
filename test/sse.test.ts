import { describe, expect, it } from "vitest";
import { deltasFromSseData, SseDecoder } from "../src/provider/sse";

describe("SseDecoder", () => {
  it("parses events that are split across chunks and CRLF frames", () => {
    const decoder = new SseDecoder();
    const first = decoder.push('data: {"choices":[{"delta":{"content":"hel');
    expect(first).toEqual([]);
    const second = decoder.push('lo"}}]}\r\n\r\ndata: [DONE]\n\n');
    expect(second.map((event) => event.data)).toEqual([
      '{"choices":[{"delta":{"content":"hello"}}]}',
      "[DONE]",
    ]);
  });

  it("joins multi-line data fields and ignores comments", () => {
    const decoder = new SseDecoder();
    const events = decoder.push(": keep-alive\ndata: foo\ndata: bar\n\n");
    expect(events).toEqual([{ data: "foo\nbar" }]);
  });

  it("flushes a trailing event without a blank line", () => {
    const decoder = new SseDecoder();
    decoder.push("data: [DONE]");
    expect(decoder.finish()).toEqual([{ data: "[DONE]" }]);
  });
});

describe("deltasFromSseData", () => {
  it("reads content, the done sentinel, and an error payload", () => {
    expect(deltasFromSseData('{"choices":[{"delta":{"content":"hi"}}]}')).toEqual({ text: "hi" });
    expect(deltasFromSseData("[DONE]")).toEqual({ done: true });
    expect(deltasFromSseData('{"error":{"message":"nope"}}')).toEqual({ error: "nope" });
    expect(deltasFromSseData("not-json")).toEqual({});
    expect(deltasFromSseData('{"choices":[{"delta":{}}]}')).toEqual({});
  });
});
