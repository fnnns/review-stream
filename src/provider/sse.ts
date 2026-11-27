export interface SseEvent {
  data: string;
}

/**
 * Incremental parser for Server-Sent Events, including chunks that split
 * an event or a CRLF boundary.
 */
export class SseDecoder {
  private buffer = "";

  push(chunk: string): SseEvent[] {
    this.buffer += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const events: SseEvent[] = [];
    while (true) {
      const splitAt = this.buffer.indexOf("\n\n");
      if (splitAt === -1) {
        break;
      }
      const raw = this.buffer.slice(0, splitAt);
      this.buffer = this.buffer.slice(splitAt + 2);
      const data = dataField(raw);
      if (data !== undefined) {
        events.push({ data });
      }
    }
    return events;
  }

  finish(): SseEvent[] {
    if (!this.buffer.trim()) {
      this.buffer = "";
      return [];
    }
    const data = dataField(this.buffer);
    this.buffer = "";
    return data !== undefined ? [{ data }] : [];
  }
}

function dataField(raw: string): string | undefined {
  const lines = raw.split("\n");
  const dataLines: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  }
  if (dataLines.length === 0) {
    return undefined;
  }
  return dataLines.join("\n");
}

export interface ChatDelta {
  text?: string;
  done?: boolean;
  error?: string;
}

export function deltasFromSseData(data: string): ChatDelta {
  const trimmed = data.trim();
  if (trimmed === "[DONE]") {
    return { done: true };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return {};
  }
  if (!payload || typeof payload !== "object") {
    return {};
  }
  const record = payload as {
    error?: { message?: unknown };
    choices?: Array<{ delta?: { content?: unknown } }>;
  };
  if (record.error && typeof record.error.message === "string" && record.error.message) {
    return { error: record.error.message };
  }
  const content = record.choices?.[0]?.delta?.content;
  if (typeof content === "string" && content.length > 0) {
    return { text: content };
  }
  return {};
}
