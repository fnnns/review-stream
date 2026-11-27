import { describe, expect, it } from "vitest";
import { planResume, ReviewSession } from "../src/session/session";

function startSession(): ReviewSession {
  const session = new ReviewSession();
  session.start({
    instruction: "write a function",
    before: "const a = 1;\n",
    after: "",
    regionStart: 12,
  });
  session.beginUpstream();
  return session;
}

describe("ReviewSession", () => {
  it("paces text out of the buffer and records where it was written", () => {
    const session = startSession();
    session.push("const b = 2;\nconst c = 3;\n");
    expect(session.take(13)).toBe("const b = 2;\n");
    expect(session.commit("const b = 2;\n")).toBe(12);
    expect(session.regionEnd).toBe(25);
    expect(session.buffer.peek()).toBe("const c = 3;\n");
    session.pause();
    expect(session.phase).toBe("paused");
    expect(session.buffer.isEmpty()).toBe(false);
  });

  it("discards the unwritten buffer when the user edits, including an edit in the middle", () => {
    const session = startSession();
    session.push("const b = 2;\nconst c = 3;\n");
    session.commit(session.take(13));
    const dropped = session.applyUserEdits([{ start: 14, end: 14, insertedLength: 4 }]);
    expect(dropped).toBe("const c = 3;\n".length);
    expect(session.buffer.isEmpty()).toBe(true);
    expect(session.phase).toBe("paused");
    expect(session.userEdited).toBe(true);
    expect(session.regionStart).toBe(12);
    expect(session.regionEnd).toBe(29);
  });

  it("plans a drain when the pause did not change the file and text is still buffered", () => {
    const session = startSession();
    session.push("pending");
    session.markUpstreamAborted();
    session.pause();
    expect(planResume(session, "typescript")).toEqual({ type: "drain" });
    expect(session.phase).toBe("streaming");
    expect(session.buffer.peek()).toBe("pending");
  });

  it("plans a continuation from the edited document and drops the stale buffer", () => {
    const session = startSession();
    session.push("const b = 2;\nSTALE");
    session.commit(session.take(13));
    session.pause();
    session.applyUserEdits([{ start: 0, end: 0, insertedLength: 2 }]);
    session.syncFromDocument(`XX${"const a = 1;\nconst b = 2;\n"}`);
    const plan = planResume(session, "typescript");
    expect(plan.type).toBe("continue");
    expect(session.buffer.isEmpty()).toBe(true);
    expect(session.userEdited).toBe(false);
    if (plan.type !== "continue") {
      return;
    }
    const user = plan.messages.find((message) => message.role === "user")?.content ?? "";
    expect(user).toContain("write a function");
    expect(user).toContain("XXconst a = 1;\nconst b = 2;\n");
    expect(user).toContain("Output only the continuation");
    expect(user).not.toContain("STALE");
  });

  it("asks the model to continue after a pause that aborted the request with an empty buffer", () => {
    const session = startSession();
    session.markUpstreamAborted();
    session.pause();
    const plan = planResume(session);
    expect(plan.type).toBe("continue");
    if (plan.type === "continue") {
      expect(plan.messages[0]?.content).toContain("Output ONLY the raw continuation");
    }
  });

  it("completes when the model finished during the pause and nothing is buffered", () => {
    const session = startSession();
    session.pause();
    session.markUpstreamDone();
    expect(session.phase).toBe("paused");
    expect(planResume(session)).toEqual({ type: "complete" });
    expect(session.phase).toBe("completed");
  });

  it("trims an echoed suffix out of the buffer before deleting written text", () => {
    const session = new ReviewSession();
    session.start({
      instruction: "fill the signature",
      before: "function add(",
      after: " {\n  return a + b;\n}\n",
      regionStart: "function add(".length,
    });
    session.beginUpstream();
    session.push("a: number");
    session.commit(session.take(20));
    session.push(", b: number) {\n  return a + b;\n}\n");
    expect(session.trimTrailingEcho(session.after)).toBe(0);
    expect(session.buffer.peek()).toBe(", b: number)");
  });

  it("deletes a trailing echo that was already written", () => {
    const session = new ReviewSession();
    const after = "\n}\n";
    session.start({ instruction: "body", before: "function f() {", after, regionStart: 13 });
    session.beginUpstream();
    const text = "\n  return 1;\n}\n";
    session.push(text);
    session.commit(session.take(text.length));
    expect(session.trimTrailingEcho(after)).toBe(after.length);
    expect(session.inserted.endsWith("return 1;")).toBe(true);
    expect(session.regionEnd).toBe(13 + text.length - after.length);
  });

  it("stops and forgets the buffer", () => {
    const session = startSession();
    session.push("nope");
    session.stop();
    expect(session.phase).toBe("stopped");
    expect(session.buffer.isEmpty()).toBe(true);
    expect(session.lastDiscarded).toBe(4);
  });
});
