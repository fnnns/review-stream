import { anySignal, ProviderError } from "./errors";
import { deltasFromSseData, SseDecoder, type ChatDelta } from "./sse";
import type { LlmProvider, StreamRequest } from "./types";

export interface OpenAiProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

export function joinChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (base.endsWith("/chat/completions")) {
    return base;
  }
  return `${base}/chat/completions`;
}

/**
 * OpenAI-compatible `/chat/completions` streaming client.
 * Works with OpenAI, OpenRouter, LM Studio, vLLM, and Ollama's OpenAI endpoint.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly id = "openai";

  constructor(private readonly config: OpenAiProviderConfig) {}

  async *stream(request: StreamRequest): AsyncIterable<string> {
    const timeoutMs = this.config.timeoutMs ?? 120_000;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const linked = anySignal([request.signal, timeout.signal]);
    try {
      const response = await fetch(joinChatCompletionsUrl(this.config.baseUrl), {
        method: "POST",
        signal: linked.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(buildBody(this.config.model, request)),
      });
      if (!response.ok) {
        const body = await response.text();
        throw new ProviderError(`Request failed (${response.status}): ${body.slice(0, 400)}`);
      }
      if (!response.body) {
        throw new ProviderError("The response did not include a body.");
      }
      yield* readSseText(response.body);
    } finally {
      clearTimeout(timer);
      linked.dispose();
    }
  }
}

function takeDelta(data: string): ChatDelta {
  const delta = deltasFromSseData(data);
  if (delta.error) {
    throw new ProviderError(delta.error);
  }
  return delta;
}

export function buildBody(model: string, request: StreamRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages: request.messages,
    stream: true,
    temperature: request.temperature ?? 0.2,
  };
  if (request.maxTokens && request.maxTokens > 0) {
    body.max_tokens = request.maxTokens;
  }
  return body;
}

async function* readSseText(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const sse = new SseDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      for (const event of sse.push(decoder.decode(value, { stream: true }))) {
        if (yield* yieldDelta(event.data)) {
          return;
        }
      }
    }
    for (const event of sse.finish()) {
      if (yield* yieldDelta(event.data)) {
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* yieldDelta(data: string): AsyncGenerator<string, boolean> {
  const delta = takeDelta(data);
  if (delta.done) {
    return true;
  }
  if (delta.text) {
    yield delta.text;
  }
  return false;
}
