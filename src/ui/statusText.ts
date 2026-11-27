import type { SessionPhase } from "../session/session";

export interface StatusInput {
  phase: SessionPhase;
  charsPerSecond: number;
  instant: boolean;
  bufferedChars: number;
}

export function formatStatus(input: StatusInput): { text: string; tooltip: string } {
  const speed = input.instant ? "instant" : `${Math.round(input.charsPerSecond)} ch/s`;
  const buffered = input.bufferedChars > 0 ? ` · buffer ${input.bufferedChars}` : "";
  switch (input.phase) {
    case "streaming":
      return {
        text: `$(loading~spin) Review: generating · ${speed}${buffered}`,
        tooltip: "Generating. Click to pause.",
      };
    case "paused":
      return {
        text: `$(debug-pause) Review: paused · ${speed}${buffered}`,
        tooltip: "Paused. Edit the file, then click to resume.",
      };
    case "completed":
      return {
        text: `$(check) Review: done · ${speed}`,
        tooltip: "Generation finished. AI-written text stays highlighted until you edit it or clear highlights.",
      };
    case "stopped":
      return {
        text: "$(debug-stop) Review: stopped",
        tooltip: "Stopped. Buffered text was discarded.",
      };
    case "error":
      return {
        text: "$(error) Review: error",
        tooltip: "Review Stream hit an error. Open the Review Stream output for details.",
      };
    default:
      return {
        text: `$(pencil) Review: idle · ${speed}`,
        tooltip: "Review Stream is idle. Click to open the panel.",
      };
  }
}
