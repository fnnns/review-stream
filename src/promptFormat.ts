import type { ChatMessage } from "./provider/types";

export const BEFORE_START = "<<<REVIEW_STREAM_BEFORE>>>";
export const BEFORE_END = "<<<END_REVIEW_STREAM_BEFORE>>>";
export const AFTER_START = "<<<REVIEW_STREAM_AFTER>>>";
export const AFTER_END = "<<<END_REVIEW_STREAM_AFTER>>>";

export interface PromptContext {
  instruction: string;
  before: string;
  after: string;
  languageId?: string;
}

const INITIAL_SYSTEM = [
  "You write text that is inserted directly into an editor at the cursor.",
  "Output ONLY the raw text to insert.",
  "Do not wrap the answer in markdown fences.",
  "Do not explain, apologize, or add a preamble.",
  "Do not repeat text that is already before the cursor.",
  "Do not repeat text that is already after the cursor.",
  "Match the surrounding file's style, indentation, and language.",
].join("\n");

const CONTINUATION_SYSTEM = [
  "You continue an in-progress edit inside a text editor.",
  "The user paused generation and may have edited the file. The current file content is the only source of truth.",
  "Output ONLY the raw continuation that should be inserted at the cursor.",
  "Do not repeat any text that already appears before the cursor.",
  "Do not repeat or rewrite text that appears after the cursor.",
  "Do not restore text the user deleted and do not revert their edits.",
  "Do not wrap the answer in markdown fences.",
  "Do not explain, apologize, or add a preamble.",
  "If the original instruction is already satisfied by the current file, output nothing.",
].join("\n");

export function buildInitialMessages(input: PromptContext): ChatMessage[] {
  return [
    { role: "system", content: INITIAL_SYSTEM },
    {
      role: "user",
      content: formatUserContent(
        input,
        "Insert only the text that fulfills the instruction. Output only the insertion.",
      ),
    },
  ];
}

export function buildContinuationMessages(input: PromptContext): ChatMessage[] {
  return [
    { role: "system", content: CONTINUATION_SYSTEM },
    {
      role: "user",
      content: formatUserContent(
        input,
        "Output only the continuation to insert between BEFORE and AFTER. Do not rewrite earlier content.",
      ),
    },
  ];
}

export function formatUserContent(input: PromptContext, ask: string): string {
  return [
    "Original instruction:",
    input.instruction,
    "",
    `Language: ${input.languageId ?? "plaintext"}`,
    "",
    "Text BEFORE the cursor (already in the file — do not repeat it):",
    BEFORE_START,
    input.before,
    BEFORE_END,
    "",
    "Text AFTER the cursor (already in the file — your output is inserted before this, so do not repeat it):",
    AFTER_START,
    input.after,
    AFTER_END,
    "",
    ask,
  ].join("\n");
}

export function extractBlock(text: string, start: string, end: string): string | undefined {
  const startIndex = text.indexOf(start);
  if (startIndex === -1) {
    return undefined;
  }
  let from = startIndex + start.length;
  if (text.startsWith("\n", from)) {
    from += 1;
  }
  const endIndex = text.indexOf(end, from);
  if (endIndex === -1) {
    return undefined;
  }
  let body = text.slice(from, endIndex);
  if (body.endsWith("\n")) {
    body = body.slice(0, -1);
  }
  return body;
}

export function isContinuationPrompt(messages: ChatMessage[]): boolean {
  return messages.some(
    (message) => message.role === "system" && message.content.includes("continue an in-progress edit"),
  );
}
