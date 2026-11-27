import { BEFORE_END, BEFORE_START, extractBlock, isContinuationPrompt } from "../promptFormat";
import type { ChatMessage, LlmProvider, StreamRequest } from "./types";

export interface MockProviderOptions {
  chunkSize?: number;
  delayMs?: number;
}

/**
 * Local stand-in for the chat API. It streams a short sample and, on resume,
 * repeats the tail of the current file so overlap stripping has something to remove.
 */
export class MockProvider implements LlmProvider {
  readonly id = "mock";

  constructor(private readonly options: MockProviderOptions = {}) {}

  async *stream(request: StreamRequest): AsyncIterable<string> {
    const text = renderMock(request.messages);
    const size = this.options.chunkSize ?? 6;
    const delayMs = this.options.delayMs ?? 18;
    for (let index = 0; index < text.length; index += size) {
      if (request.signal.aborted) {
        return;
      }
      if (delayMs > 0) {
        await sleep(delayMs, request.signal);
      }
      yield text.slice(index, index + size);
    }
  }
}

export function renderMock(messages: ChatMessage[]): string {
  const user = messages
    .filter((message) => message.role === "user")
    .map((message) => message.content)
    .join("\n\n");
  const before = extractBlock(user, BEFORE_START, BEFORE_END) ?? "";
  const instruction = extractInstruction(user);
  const body = sampleBody(instruction);
  if (!isContinuationPrompt(messages)) {
    return body;
  }
  const echoLength = Math.min(24, before.length);
  const echo = echoLength >= 8 ? before.slice(-echoLength) : "";
  return `${echo}${body}`;
}

function extractInstruction(user: string): string {
  const match = user.match(/Original instruction:\n([\s\S]*?)\n\nLanguage:/);
  return match?.[1]?.trim() || "continue the file";
}

function sampleBody(instruction: string): string {
  const note = instruction.replace(/\s+/g, " ").trim().slice(0, 80);
  return [
    "// Review Stream mock provider",
    `// Instruction: ${note}`,
    "export function reviewedResult() {",
    `  const note = ${JSON.stringify(note)};`,
    "  return { note, reviewed: true };",
    "}",
    "",
  ].join("\n");
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function abortError(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}
