export type RiskSeverity = "low" | "medium" | "high";

export interface RiskFinding {
  rule: string;
  severity: RiskSeverity;
  message: string;
  /** Shown on hover and in the Problems entry. */
  detail: string;
  start: number;
  end: number;
  snippet: string;
}

interface RiskRule {
  id: string;
  severity: RiskSeverity;
  message: string;
  detail: string;
  pattern: RegExp;
  skip?: (match: RegExpExecArray, text: string) => boolean;
}

const RULES: RiskRule[] = [
  {
    id: "hardcoded-secret",
    severity: "high",
    message: "Possible hardcoded secret",
    detail:
      "A credential appears to be written into source. Move it to a secret store or an environment variable, and rotate it if this value is real.",
    pattern:
      /(?:api[_-]?key|secret|password|passwd|pwd|token|access[_-]?key)\s*[:=]\s*['"]([^'"]{8,})['"]/gi,
    skip: (match) => isPlaceholderSecret(match[1] ?? "") || /process\.env|os\.environ|getenv|import\.meta\.env/.test(match[0]),
  },
  {
    id: "hardcoded-secret",
    severity: "high",
    message: "Possible cloud access key",
    detail: "This looks like an AWS-style access key id. It should not be committed.",
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    id: "hardcoded-secret",
    severity: "high",
    message: "Private key material",
    detail: "A private key header is in the source. Keep key files out of the repository.",
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  },
  {
    id: "eval-exec",
    severity: "high",
    message: "Dynamic code execution",
    detail:
      "eval or new Function runs text as code. If any part of that text can come from a user, this is code injection. Prefer a parser or an explicit API.",
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(|(?<![\w.])exec\s*\(/g,
  },
  {
    id: "shell-injection",
    severity: "high",
    message: "Shell or command execution",
    detail:
      "This starts a shell or OS command. Concatenating untrusted input into the command string is command injection. Pass an argument array and avoid shell: true.",
    pattern:
      /\b(?:execFileSync|execSync|child_process\.exec)\s*\(|\bos\.system\s*\(|\bRuntime\.getRuntime\(\)\.exec\s*\(|\bsubprocess\.(?:call|run|Popen|check_output)\s*\(/g,
    skip: (match, text) => {
      if (!match[0].includes("subprocess")) {
        return false;
      }
      const lineStart = text.lastIndexOf("\n", match.index - 1) + 1;
      const lineEnd = text.indexOf("\n", match.index);
      const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
      return !/shell\s*=\s*True/.test(line);
    },
  },
  {
    id: "sql-concat",
    severity: "high",
    message: "SQL built with string concatenation",
    detail:
      "A SQL statement is assembled with concatenation or interpolation. Use bound parameters. Concatenation is how SQL injection gets in.",
    pattern:
      /(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b[^\n]{0,160}(?:\+|\$\{|f["']|%s|\.format\s*\()|(?:\+|\$\{|f["'])[^\n]{0,80}(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b/gi,
  },
  {
    id: "unsafe-deserialize",
    severity: "high",
    message: "Unsafe deserialization",
    detail:
      "This loader can instantiate objects from untrusted bytes (pickle, unsafe YAML, PHP unserialize, Java readObject). Use a safe format such as JSON or yaml.safe_load.",
    pattern: /\bpickle\.loads?\s*\(|\byaml\.load\s*\(|\bmarshal\.loads?\s*\(|\bunserialize\s*\(|\bObjectInputStream\b|\.readObject\s*\(/g,
    skip: (match, text) => {
      if (!match[0].includes("yaml.load")) {
        return false;
      }
      const line = lineAt(text, match.index);
      return /safe_load|SafeLoader|SAFE_LOADER/.test(line);
    },
  },
  {
    id: "tls-verify-disabled",
    severity: "high",
    message: "TLS verification disabled",
    detail:
      "Certificate checks are turned off. Traffic can be intercepted. Keep verification on outside a deliberate local debug setup.",
    pattern:
      /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|InsecureSkipVerify\s*:\s*true|CURLOPT_SSL_VERIFYPEER\s*,\s*false|--insecure\b|(?:^|\s)-k\b/g,
  },
  {
    id: "exception-swallow",
    severity: "medium",
    message: "Error swallowed",
    detail:
      "An empty catch or a bare except/pass hides failures. Log the error or narrow the handler so unexpected failures still surface.",
    pattern: /catch\s*(?:\([^)]*\))?\s*\{\s*\}|except\s*(?:Exception|BaseException)?\s*:\s*(?:\n\s*pass|pass|\.\.\.)/g,
  },
  {
    id: "file-deletion",
    severity: "high",
    message: "Recursive delete",
    detail: "This deletes a tree of files. Confirm the path cannot be influenced by untrusted input.",
    pattern: /\brm\s+-rf\b|\bshutil\.rmtree\s*\(/g,
  },
  {
    id: "file-deletion",
    severity: "medium",
    message: "File deletion",
    detail: "This removes a file or directory. Check that the path is the one you intend.",
    pattern: /\b(?:unlinkSync|rmSync|rmdirSync|rimraf)\s*\(|\bfs\.(?:unlink|rm|rmdir)\s*\(|\bos\.(?:remove|unlink)\s*\(/g,
  },
  {
    id: "network-call",
    severity: "medium",
    message: "Outbound network call",
    detail:
      "This contacts another machine. Confirm the destination, what data leaves the process, and how failures are handled.",
    pattern:
      /\bfetch\s*\(|\baxios\b|\brequests\.(?:get|post|put|delete|patch|head)\s*\(|\bhttps?\.request\s*\(|\burllib\b|\bXMLHttpRequest\b|\bnet\.connect\s*\(|\bWebSocket\s*\(/g,
  },
  {
    id: "dependency-install",
    severity: "medium",
    message: "Dependency install",
    detail:
      "This installs packages at runtime. That can pull untrusted code. Pin dependencies in a lockfile instead of installing during execution.",
    pattern: /\b(?:npm\s+(?:install|i)|yarn\s+add|pnpm\s+add|pip3?\s+install|cargo\s+add|go\s+get|gem\s+install|apt-get\s+install)\b/g,
  },
];

/**
 * Local, synchronous scan. Offsets are UTF-16 indexes into `text`.
 * Comments are ignored. Placeholder secrets and env lookups are not flagged.
 */
export function scanRisks(text: string, _languageId = ""): RiskFinding[] {
  if (!text) {
    return [];
  }
  const findings: RiskFinding[] = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let match = rule.pattern.exec(text);
    while (match) {
      if (match[0].length === 0) {
        rule.pattern.lastIndex += 1;
      } else if (!isInComment(text, match.index) && !rule.skip?.(match, text)) {
        findings.push({
          rule: rule.id,
          severity: rule.severity,
          message: rule.message,
          detail: rule.detail,
          start: match.index,
          end: match.index + match[0].length,
          snippet: match[0].replace(/\s+/g, " ").slice(0, 80),
        });
      }
      match = rule.pattern.exec(text);
    }
  }
  findings.sort((a, b) => a.start - b.start || a.end - b.end);
  return findings;
}

export function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (normalized.length < 8) {
    return true;
  }
  if (/^(x+|changeme|password|secret|token|example|placeholder|todo|dummy|redacted|\*+|<.*>)$/i.test(normalized)) {
    return true;
  }
  return /your[-_ ]|example|placeholder|\$\{|process\.env|changeme/.test(normalized);
}

function isInComment(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  const before = text.slice(lineStart, index);
  const slashes = before.lastIndexOf("//");
  if (slashes !== -1 && !oddQuotes(before.slice(0, slashes))) {
    return true;
  }
  return /^\s*#/.test(before);
}

function oddQuotes(text: string): boolean {
  const quotes = text.match(/['"]/g);
  return (quotes?.length ?? 0) % 2 === 1;
}

function lineAt(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? text.length : end);
}
