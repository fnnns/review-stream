export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface StreamRequest {
  messages: ChatMessage[];
  signal: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}

/**
 * Streaming chat backend. The session and the editor only depend on this.
 * An Anthropic (or other) provider can be added beside the OpenAI one
 * without changing pause, speed, or continuation.
 */
export interface LlmProvider {
  readonly id: string;
  stream(request: StreamRequest): AsyncIterable<string>;
}
