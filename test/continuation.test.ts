import { describe, expect, it } from "vitest";
import { renderMock } from "../src/provider/mock";
import {
  AFTER_END,
  AFTER_START,
  BEFORE_END,
  BEFORE_START,
  buildContinuationMessages,
  buildInitialMessages,
  extractBlock,
} from "../src/promptFormat";
import { StreamSanitizer } from "../src/session/sanitize";

describe("continuation prompt", () => {
  const before = "function add(a, b) {\n";
  const after = "}\n";

  it("tells the model to continue from the current file and not rewrite it", () => {
    const messages = buildContinuationMessages({
      instruction: "return the sum",
      before,
      after,
      languageId: "typescript",
    });
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("current file content is the only source of truth");
    expect(messages[0]?.content).toContain("Do not restore text the user deleted");
    expect(messages[0]?.content).toContain("Output ONLY the raw continuation");
    const user = messages[1]?.content ?? "";
    expect(user).toContain("return the sum");
    expect(user).toContain("Output only the continuation");
    expect(user).toContain("Do not rewrite earlier content");
    expect(extractBlock(user, BEFORE_START, BEFORE_END)).toBe(before);
    expect(extractBlock(user, AFTER_START, AFTER_END)).toBe(after);
    expect(user).toContain("Language: typescript");
  });

  it("uses a different system prompt for the first insertion", () => {
    const messages = buildInitialMessages({
      instruction: "create a counter",
      before: "",
      after: "",
    });
    expect(messages[0]?.content).toContain("inserted directly into an editor");
    expect(messages[0]?.content).not.toContain("continue an in-progress edit");
  });

  it("round-trips an empty region and a region that ends with a newline", () => {
    const user = buildContinuationMessages({
      instruction: "keep going",
      before: "line\n",
      after: "",
    })[1]?.content ?? "";
    expect(extractBlock(user, BEFORE_START, BEFORE_END)).toBe("line\n");
    expect(extractBlock(user, AFTER_START, AFTER_END)).toBe("");
  });

  it("strips the tail the mock provider echoes when a review resumes", () => {
    const file = "export const ready = true;\nconst label = 'review';\n";
    const messages = buildContinuationMessages({
      instruction: "add a helper",
      before: file,
      after: "",
      languageId: "typescript",
    });
    const raw = renderMock(messages);
    expect(raw.startsWith(file.slice(-24))).toBe(true);
    const sanitizer = new StreamSanitizer({ before: file, after: "" });
    let written = "";
    for (let index = 0; index < raw.length; index += 5) {
      written += sanitizer.push(raw.slice(index, index + 5));
    }
    written += sanitizer.finish();
    expect(written.includes(file.slice(-24))).toBe(false);
    expect(written).toContain("export function reviewedResult()");
    expect(written).toContain("add a helper");
  });
});
