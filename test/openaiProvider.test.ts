import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "../src/provider/errors";
import { buildBody, joinChatCompletionsUrl, OpenAiCompatibleProvider } from "../src/provider/openai";

afterEach(() => {
  vi.unstubAllGlobals();
});

function sseBody(parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    },
  });
}

async function collect(iterable: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const chunk of iterable) {
    text += chunk;
  }
  return text;
}

describe("joinChatCompletionsUrl", () => {
  it("appends the chat path once", () => {
    expect(joinChatCompletionsUrl("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(joinChatCompletionsUrl("http://localhost:11434/v1/chat/completions")).toBe(
      "http://localhost:11434/v1/chat/completions",
    );
  });
});

describe("buildBody", () => {
  it("omits max_tokens until the setting is positive", () => {
    const messages = [{ role: "user" as const, content: "hi" }];
    expect(buildBody("gpt-4o-mini", { messages, signal: new AbortController().signal })).not.toHaveProperty(
      "max_tokens",
    );
    expect(
      buildBody("gpt-4o-mini", { messages, signal: new AbortController().signal, maxTokens: 128 }).max_tokens,
    ).toBe(128);
  });
});

describe("OpenAiCompatibleProvider", () => {
  it("streams content deltas and stops on [DONE]", async () => {
    const seen: { url?: string; auth?: string; body?: { model?: string; stream?: boolean } } = {};
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      seen.url = url;
      seen.auth = new Headers(init.headers).get("Authorization") ?? undefined;
      seen.body = JSON.parse(String(init.body));
      return new Response(
        sseBody([
          'data: {"choices":[{"delta":{"content":"hel"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    });
    const provider = new OpenAiCompatibleProvider({
      baseUrl: "https://example.test/v1",
      apiKey: "secret",
      model: "demo-model",
    });
    const text = await collect(
      provider.stream({
        messages: [{ role: "user", content: "write code" }],
        signal: new AbortController().signal,
      }),
    );
    expect(text).toBe("hello");
    expect(seen.url).toBe("https://example.test/v1/chat/completions");
    expect(seen.auth).toBe("Bearer secret");
    expect(seen.body).toMatchObject({ model: "demo-model", stream: true });
  });

  it("raises a provider error for a failed response", async () => {
    vi.stubGlobal("fetch", async () => new Response("missing key", { status: 401 }));
    const provider = new OpenAiCompatibleProvider({
      baseUrl: "https://example.test/v1",
      apiKey: "nope",
      model: "demo",
    });
    await expect(
      collect(provider.stream({ messages: [{ role: "user", content: "x" }], signal: new AbortController().signal })),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it("raises when the stream itself reports an error", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(sseBody(['data: {"error":{"message":"overloaded"}}\n\n']), { status: 200 }),
    );
    const provider = new OpenAiCompatibleProvider({
      baseUrl: "https://example.test/v1",
      apiKey: "secret",
      model: "demo",
    });
    await expect(
      collect(provider.stream({ messages: [{ role: "user", content: "x" }], signal: new AbortController().signal })),
    ).rejects.toThrow(/overloaded/);
  });
});
