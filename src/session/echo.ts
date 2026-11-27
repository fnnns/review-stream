/** Default minimum duplicated length we are willing to delete. */
export const DEFAULT_MIN_ECHO = 8;

/** Only the tail of a long prefix is searched for a partial echo. */
export const DEFAULT_TAIL_WINDOW = 8000;

/**
 * Longest prefix of `next` that is a suffix of `prior`.
 * A shorter length is not necessarily also a match (`hello` vs `hello world`),
 * so this is the KMP border at the end of `prior`, not a binary search.
 */
export function longestSuffixPrefix(prior: string, next: string): number {
  if (!prior || !next) {
    return 0;
  }
  const max = Math.min(prior.length, next.length);
  const pattern = next.slice(0, max);
  const tail = prior.slice(-max);
  const pi = new Uint32Array(pattern.length);
  let matched = 0;
  for (let index = 1; index < pattern.length; index += 1) {
    while (matched > 0 && pattern[index] !== pattern[matched]) {
      matched = pi[matched - 1];
    }
    if (pattern[index] === pattern[matched]) {
      matched += 1;
    }
    pi[index] = matched;
  }
  matched = 0;
  for (let index = 0; index < tail.length; index += 1) {
    while (matched > 0 && tail[index] !== pattern[matched]) {
      matched = pi[matched - 1];
    }
    if (tail[index] === pattern[matched]) {
      matched += 1;
      if (matched === pattern.length && index < tail.length - 1) {
        matched = pi[matched - 1];
      }
    }
  }
  return matched;
}

/**
 * True when some suffix of `prior` is longer than `held` and still starts with `held`.
 * That means more model text could turn the current buffer into a longer echo,
 * so the caller should keep holding instead of writing it.
 */
export function hasExtensibleOverlap(prior: string, held: string): boolean {
  if (!held || held.length >= prior.length) {
    return false;
  }
  const limit = prior.length - held.length - 1;
  const index = prior.indexOf(held);
  return index !== -1 && index <= limit;
}

export function echoIsWorthStripping(echoed: string, minEcho = DEFAULT_MIN_ECHO): boolean {
  if (echoed.length >= minEcho) {
    return true;
  }
  return echoed.length >= 2 && echoed.includes("\n");
}

export function shouldStripEcho(prior: string, echoLength: number, minEcho = DEFAULT_MIN_ECHO): boolean {
  if (echoLength <= 0 || echoLength > prior.length) {
    return false;
  }
  return echoIsWorthStripping(prior.slice(-echoLength), minEcho);
}

export type EchoDecision =
  | { kind: "hold" }
  | { kind: "emit"; text: string; stripped: number };

/**
 * Decide how much of the leading model text is a duplicate of `before`
 * (the file contents before the insertion cursor).
 *
 * Hold while `held` is still a plausible duplicate:
 * - a not-yet-complete copy of the whole prefix, or
 * - a not-yet-complete copy of some longer suffix in the tail window.
 * Once it diverges, strip the confirmed overlap when it is long enough
 * (or a whole line) and emit only the new tail.
 */
export function decideLeadingEcho(
  before: string,
  held: string,
  minEcho = DEFAULT_MIN_ECHO,
  window = DEFAULT_TAIL_WINDOW,
  force = false,
): EchoDecision {
  if (!held) {
    return { kind: "emit", text: "", stripped: 0 };
  }
  if (!before) {
    return { kind: "emit", text: held, stripped: 0 };
  }

  // The model is copying the prefix from the first character.
  if (held.length < before.length && before.startsWith(held)) {
    if (!force) {
      return { kind: "hold" };
    }
    if (shouldStripEcho(held, held.length, minEcho)) {
      return { kind: "emit", text: "", stripped: held.length };
    }
    return { kind: "emit", text: held, stripped: 0 };
  }

  // The whole prefix was copied; keep only what follows it.
  if (held.startsWith(before) && shouldStripEcho(before, before.length, minEcho)) {
    return { kind: "emit", text: held.slice(before.length), stripped: before.length };
  }

  const tail = before.length > window ? before.slice(-window) : before;
  if (!force && held.length < tail.length && hasExtensibleOverlap(tail, held)) {
    return { kind: "hold" };
  }

  const exact = longestSuffixPrefix(tail, held);
  if (shouldStripEcho(tail, exact, minEcho)) {
    return { kind: "emit", text: held.slice(exact), stripped: exact };
  }
  return { kind: "emit", text: held, stripped: 0 };
}

/**
 * Remove a suffix of `text` that duplicates the start of `after`
 * (the file contents already sitting after the cursor).
 */
export function stripTrailingOverlap(after: string, text: string, minEcho = DEFAULT_MIN_ECHO): string {
  if (!after || !text) {
    return text;
  }
  const cappedAfter = after.length > DEFAULT_TAIL_WINDOW ? after.slice(0, DEFAULT_TAIL_WINDOW) : after;
  const best = longestSuffixPrefix(text, cappedAfter);
  if (!echoIsWorthStripping(cappedAfter.slice(0, best), minEcho)) {
    return text;
  }
  return text.slice(0, text.length - best);
}
