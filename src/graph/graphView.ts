export function renderGraphHtml(cspSource: string, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Architecture</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      font-family: var(--vscode-font-family);
      font-size: 13px;
    }
    header {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      align-items: baseline;
      padding: 12px 16px 0;
    }
    h1 { font-size: 14px; font-weight: 600; margin: 0; }
    p { margin: 4px 0 0; color: var(--vscode-descriptionForeground); }
    .canvas { overflow: auto; padding: 8px 16px 20px; }
    svg { display: block; }
    .node { cursor: pointer; }
    .node rect {
      fill: var(--vscode-editorWidget-background, var(--vscode-input-background));
      stroke: var(--vscode-panel-border, var(--vscode-contrastBorder, #888));
      stroke-width: 1.25;
      rx: 6;
    }
    .node.writing rect {
      stroke: var(--vscode-focusBorder, #3794ff);
      stroke-width: 2.5;
    }
    .node.planned rect { stroke-dasharray: 4 3; opacity: 0.85; }
    .node.risk-high rect { stroke: #e5534b; }
    .node.risk-medium rect { stroke: #d4a017; }
    .node.risk-low rect { stroke: #6aa84f; }
    .node text { fill: var(--vscode-foreground); font-size: 12px; }
    .node .kind { fill: var(--vscode-descriptionForeground); font-size: 10px; }
    .edge { fill: none; stroke: var(--vscode-descriptionForeground); stroke-width: 1.25; opacity: 0.8; }
    .edge.calls { stroke-dasharray: 5 3; }
    .empty { padding: 24px 16px; color: var(--vscode-descriptionForeground); }
  </style>
</head>
<body>
  <header>
    <div>
      <h1 id="title">Architecture</h1>
      <p id="subtitle">The plan appears first. Nodes fill in as code is written. Click one to jump there.</p>
    </div>
  </header>
  <div class="canvas"><div class="empty" id="empty">No graph yet. Start a generation, or run Review Stream: Show Architecture.</div><svg id="diagram" xmlns="http://www.w3.org/2000/svg"></svg></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const svg = document.getElementById("diagram");
    const title = document.getElementById("title");
    const empty = document.getElementById("empty");
    const NS = "http://www.w3.org/2000/svg";

    function el(name, attrs) {
      const node = document.createElementNS(NS, name);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
      return node;
    }

    function draw(layout) {
      title.textContent = layout.title || "Architecture";
      svg.replaceChildren();
      if (!layout.nodes || layout.nodes.length === 0) {
        empty.style.display = "block";
        svg.style.display = "none";
        return;
      }
      empty.style.display = "none";
      svg.style.display = "block";
      svg.setAttribute("viewBox", "0 0 " + layout.width + " " + layout.height);
      svg.setAttribute("width", String(Math.max(layout.width, 360)));
      svg.setAttribute("height", String(layout.height));
      const byId = new Map(layout.nodes.map((node) => [node.id, node]));
      for (const edge of layout.edges || []) {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (!from || !to) continue;
        const x1 = from.x + from.width / 2;
        const y1 = from.y + from.height;
        const x2 = to.x + to.width / 2;
        const y2 = to.y;
        const path = el("path", {
          d: "M " + x1 + " " + y1 + " C " + x1 + " " + ((y1 + y2) / 2) + ", " + x2 + " " + ((y1 + y2) / 2) + ", " + x2 + " " + y2,
          class: "edge " + edge.kind,
        });
        svg.appendChild(path);
      }
      for (const node of layout.nodes) {
        const group = el("g", { class: "node " + node.status + " risk-" + node.risk, "data-id": node.id });
        group.appendChild(el("rect", { x: node.x, y: node.y, width: node.width, height: node.height }));
        const label = el("text", { x: node.x + 10, y: node.y + 18 });
        label.textContent = node.label;
        const meta = el("text", { x: node.x + 10, y: node.y + 32, class: "kind" });
        const bits = [node.kind];
        if (node.status === "writing") bits.push("writing");
        if (node.risk && node.risk !== "none") bits.push(node.risk + " risk");
        meta.textContent = bits.join(" · ");
        group.appendChild(label);
        group.appendChild(meta);
        group.addEventListener("click", () => vscode.postMessage({ type: "reveal", id: node.id }));
        svg.appendChild(group);
      }
    }

    window.addEventListener("message", (event) => {
      const message = event.data;
      if (message && message.type === "graph") draw(message.layout);
    });
    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
