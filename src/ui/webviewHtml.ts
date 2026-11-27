export function renderSidebarHtml(cspSource: string, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Review Stream</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      background: var(--vscode-sideBar-background);
    }
    h1 {
      font-size: 15px;
      font-weight: 600;
      margin: 0 0 4px;
    }
    .lede {
      margin: 0 0 14px;
      color: var(--vscode-descriptionForeground);
      line-height: 1.4;
    }
    label {
      display: block;
      margin: 12px 0 6px;
      font-size: 12px;
      letter-spacing: 0.02em;
      color: var(--vscode-descriptionForeground);
    }
    textarea, input[type="text"], select {
      width: 100%;
      color: var(--vscode-input-foreground);
      background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent);
      border-radius: 4px;
      padding: 6px 8px;
      font-family: inherit;
      font-size: inherit;
    }
    textarea { min-height: 96px; resize: vertical; line-height: 1.4; }
    textarea:focus, input:focus, select:focus { outline: 1px solid var(--vscode-focusBorder); }
    .row { display: flex; gap: 8px; }
    .row > * { flex: 1; }
    .speed {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    input[type="range"] { flex: 1; accent-color: var(--vscode-button-background); }
    .speed-value {
      min-width: 72px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .checks { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
    .checks label { margin: 0; color: var(--vscode-foreground); }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
    button {
      border: 0;
      border-radius: 4px;
      padding: 6px 10px;
      cursor: pointer;
      color: var(--vscode-button-foreground);
      background: var(--vscode-button-background);
      font-family: inherit;
      font-size: 12px;
    }
    button.secondary {
      color: var(--vscode-button-secondaryForeground);
      background: var(--vscode-button-secondaryBackground);
    }
    button:disabled { opacity: 0.45; cursor: default; }
    .status {
      margin-top: 14px;
      padding: 8px 10px;
      border-radius: 4px;
      background: var(--vscode-editorWidget-background, var(--vscode-input-background));
      border: 1px solid var(--vscode-panel-border, transparent);
      line-height: 1.4;
    }
    .status strong { font-weight: 600; }
    .meta {
      margin-top: 10px;
      color: var(--vscode-descriptionForeground);
      font-size: 12px;
      line-height: 1.45;
    }
    kbd {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
    }
  </style>
</head>
<body>
  <h1>Review while it writes</h1>
  <p class="lede">The model streams into the editor at a pace you set. Pause, change the code, then resume. It continues from the file as it is now.</p>

  <label for="prompt">Instruction</label>
  <textarea id="prompt" placeholder="Add a retry helper that wraps fetch and respects an AbortSignal."></textarea>

  <div class="row">
    <div>
      <label for="target">Write into</label>
      <select id="target">
        <option value="cursor">Active editor, at cursor</option>
        <option value="newFile">A new untitled file</option>
      </select>
    </div>
    <div>
      <label for="language">New file language</label>
      <input id="language" type="text" value="typescript" spellcheck="false" />
    </div>
  </div>

  <label for="speed">Display speed</label>
  <div class="speed">
    <input id="speed" type="range" min="10" max="2000" step="10" value="80" />
    <span class="speed-value" id="speed-value">80 ch/s</span>
  </div>
  <div class="checks">
    <input id="instant" type="checkbox" />
    <label for="instant">Instant (write the buffer as it arrives)</label>
  </div>

  <div class="actions">
    <button id="start" type="button">Generate</button>
    <button id="pause" class="secondary" type="button">Pause</button>
    <button id="resume" class="secondary" type="button">Resume</button>
    <button id="stop" class="secondary" type="button">Stop</button>
  </div>

  <div class="status" id="status" role="status">Idle</div>
  <p class="meta" id="meta"></p>
  <p class="meta">Keys: <kbd>Ctrl+Alt+G</kbd> start · <kbd>Ctrl+Alt+;</kbd> pause/resume · <kbd>Ctrl+Alt+X</kbd> stop · <kbd>Ctrl+Alt+=</kbd> / <kbd>-</kbd> speed</p>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const promptEl = document.getElementById("prompt");
    const targetEl = document.getElementById("target");
    const languageEl = document.getElementById("language");
    const speedEl = document.getElementById("speed");
    const speedValue = document.getElementById("speed-value");
    const instantEl = document.getElementById("instant");
    const statusEl = document.getElementById("status");
    const metaEl = document.getElementById("meta");
    const previous = vscode.getState() || {};
    if (previous.prompt) promptEl.value = previous.prompt;
    if (previous.target) targetEl.value = previous.target;
    if (previous.languageId) languageEl.value = previous.languageId;

    function persist() {
      vscode.setState({
        prompt: promptEl.value,
        target: targetEl.value,
        languageId: languageEl.value,
      });
    }

    function speedLabel() {
      speedValue.textContent = instantEl.checked ? "instant" : speedEl.value + " ch/s";
    }

    function postSpeed() {
      vscode.postMessage({
        type: "setSpeed",
        charsPerSecond: Number(speedEl.value),
        instant: instantEl.checked,
      });
    }

    speedEl.addEventListener("input", () => {
      speedLabel();
      postSpeed();
    });
    instantEl.addEventListener("change", () => {
      speedLabel();
      postSpeed();
    });
    promptEl.addEventListener("input", persist);
    targetEl.addEventListener("change", persist);
    languageEl.addEventListener("input", persist);

    document.getElementById("start").addEventListener("click", () => {
      persist();
      vscode.postMessage({
        type: "start",
        prompt: promptEl.value,
        target: targetEl.value,
        languageId: languageEl.value.trim(),
      });
    });
    document.getElementById("pause").addEventListener("click", () => vscode.postMessage({ type: "pause" }));
    document.getElementById("resume").addEventListener("click", () => vscode.postMessage({ type: "resume" }));
    document.getElementById("stop").addEventListener("click", () => vscode.postMessage({ type: "stop" }));

    const phaseLabel = {
      idle: "Idle",
      streaming: "Generating",
      paused: "Paused — edit the file, then resume",
      stopped: "Stopped",
      completed: "Done",
      error: "Error",
    };

    window.addEventListener("message", (event) => {
      const message = event.data;
      if (!message || message.type !== "state") return;
      const snap = message.snapshot;
      if (document.activeElement !== speedEl) {
        speedEl.value = String(Math.max(10, Math.min(2000, Math.round(snap.charsPerSecond))));
      }
      instantEl.checked = snap.instant;
      speedLabel();
      if (!languageEl.value) languageEl.value = message.defaultLanguage || "typescript";
      const phase = phaseLabel[snap.phase] || snap.phase;
      const speed = snap.instant ? "instant" : Math.round(snap.charsPerSecond) + " ch/s";
      const buffer = snap.bufferedChars > 0 ? " · " + snap.bufferedChars + " buffered" : "";
      statusEl.textContent = phase + " · " + speed + buffer;
      if (snap.detail) statusEl.textContent += " — " + snap.detail;
      const key = message.provider === "mock" ? "mock provider, no key" : (message.hasApiKey ? "API key saved" : "API key missing");
      metaEl.textContent = message.provider + " · " + message.model + " · " + key;
    });

    speedLabel();
    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
