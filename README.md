# Review Stream

在 AI 把代码写进编辑器的同时审阅它。模型的输出先进入缓冲区，再按你设定的速度落到光标处。你可以随时暂停、直接改已经写出来的代码，然后让模型从**当前文件**接着写，而不是从它被打断前的草稿继续。

Review Stream writes model output into the editor at a pace you choose, so you can read it as it lands. Pause to edit. Resume, and the model continues from the file as it is now.

## 功能

- 在侧边栏或命令面板里写下指令，模型通过 **OpenAI 兼容的 Chat Completions 流式接口**把文本插入到当前光标，或一个新的未保存文件。
- **速度可调**。令牌先进入缓冲区，再按「字符 / 秒」写入编辑器。也可以切到 **Instant**，大约每 50ms 把缓冲区一次写完。
- **暂停 / 继续 / 停止**。暂停会立刻中止上游请求，避免继续消耗令牌；已经收到但还没写进编辑器的文本先留在缓冲区里。
- 暂停期间可以随意编辑。一旦文档发生变化，未写入的缓冲区会被丢掉。继续时，扩展把**原始指令 + 当前文件**发给模型，并要求它只输出插入点之后的续写。
- 模型如果把光标前的内容又重复了一遍，扩展会剥掉这段重叠，只把真正的新文本插进去。光标后面已经存在的文本如果被模型抄到回复末尾，也会被去掉。
- AI 写入、且你还没改过的范围会用背景色标出来。你改过的地方不再高亮，方便区分哪些是模型写的、哪些是你改的。
- **架构图**。生成前先向模型要一份 JSON 计划，同时解析当前文件和工作区里的函数、类和 import。图会在旁边的面板里跟着写字更新，正在写的节点高亮，点一下就跳到对应代码。
- **风险提示**。本地规则实时标出硬编码密钥、eval/exec、命令注入、SQL 拼接、不安全反序列化、关闭 TLS 校验、空 catch、删文件、网络请求和安装依赖。编辑器里有底色和悬停说明，Problems 面板里也有诊断。节点上会带上风险等级。默认在出现 **high** 风险时自动暂停，可以关掉。
- API Key 存在 VS Code 的 **Secret Storage** 里，不会写进设置文件。
- 内置 **mock** 提供方，不需要密钥就能试用暂停、速度和续写。

## 试用（不需要 API Key）

1. 用 VS Code 打开本目录，按 `F5` 启动扩展开发主机（会先编译）。
2. 在开发主机里打开设置，把 `reviewStream.provider` 设为 `mock`。
3. 打开一个文件，把光标放在要插入的位置。
4. 打开活动栏里的 **Review Stream**，写下指令，点 **Generate**。也可以按 `Ctrl+Alt+G`。
5. 拖动速度滑块，或按 `Ctrl+Alt+=` / `Ctrl+Alt+-`。按 `Ctrl+Alt+;` 暂停，改几行已经出现的代码，再按一次继续。
6. 开始后会先出现架构图（`Ctrl+Alt+M` 可再打开）。Mock 的计划里有 `reviewedResult` 和 `loadConfig`。代码写到哪个函数，对应节点就标成 writing。点节点会跳到那个函数。
7. Mock 示例里有一行假的 `apiKey`。默认 `reviewStream.autoPauseOnRisk` 是 `high`，写到这行会自动暂停，编辑器里标红，Problems 里能看到说明。想看完整示例不被打断，把这项设为 `off`。
8. 状态栏会显示 `generating` / `paused` / `done` 以及当前速度。点击状态栏可以暂停或继续；空闲时点击会打开侧边栏。

Mock 在续写时会故意重复文件末尾的一小段。正常情况下你不会在编辑器里看到这段重复，它会在写入前被剥掉。日志在输出面板的 **Review Stream** 频道（命令 **Review Stream: Show Output**）。

## 安装

### 开发宿主（F5）

```bash
npm install
npm test
npm run compile
```

用 VS Code 打开这个文件夹，运行调试配置 **Run Review Stream**（或直接按 `F5`）。`preLaunchTask` 会先执行 `npm run compile`。

### 打包成 VSIX

```bash
npm install
npx vsce package --allow-missing-repository -o review-stream.vsix
```

`vscode:prepublish` 会在打包前编译 TypeScript。在 VS Code 里选择 **Extensions: Install from VSIX...**，选中生成的 `review-stream.vsix`。这个文件在 `.gitignore` 里，需要本地打包，不会提交进 git。

## 配置

在设置里搜索 `Review Stream`。

| 设置 | 默认值 | 作用 |
| --- | --- | --- |
| `reviewStream.provider` | `openai` | `openai` 或 `mock` |
| `reviewStream.baseUrl` | `https://api.openai.com/v1` | OpenAI 兼容接口的根地址，扩展会请求 `{baseUrl}/chat/completions` |
| `reviewStream.model` | `gpt-4o-mini` | 模型名 |
| `reviewStream.charsPerSecond` | `80` | 写入编辑器的速度（UTF-16 码元 / 秒） |
| `reviewStream.instant` | `false` | 为 true 时不再限速，每个刻度写完当前缓冲区 |
| `reviewStream.temperature` | `0.2` | 采样温度 |
| `reviewStream.maxTokens` | `0` | 大于 0 时作为 `max_tokens` 发送；0 表示不传 |
| `reviewStream.requestTimeoutMs` | `120000` | 单次请求超时 |
| `reviewStream.newFileLanguage` | `typescript` | 「新建文件」使用的语言 id |
| `reviewStream.planFirst` | `true` | 写代码前先要一份 JSON 架构计划 |
| `reviewStream.showGraphOnStart` | `true` | 开始生成时在旁边打开架构图 |
| `reviewStream.autoPauseOnRisk` | `high` | 新风险达到该级别时暂停。`medium` 含 high，`off` 不暂停 |
| `reviewStream.llmRiskReview` | `false` | 生成结束后再让模型做一次风险说明。也可以随时跑命令 |

兼容任何提供 `/chat/completions` 流式接口的服务，例如 OpenAI、OpenRouter、LM Studio、vLLM，以及 Ollama 的 OpenAI 端点（`http://localhost:11434/v1`）。请求头是 `Authorization: Bearer <apiKey>`。

密钥：

1. 命令面板运行 **Review Stream: Set API Key**。输入框是密码模式。
2. 密钥通过 `ExtensionContext.secrets` 保存，键名是 `reviewStream.apiKey`。
3. **Review Stream: Clear API Key** 会删掉它。

## 命令与快捷键

快捷键在编辑器或 Review Stream 侧边栏聚焦时生效，可以在键盘快捷方式里改。

| 命令 | 快捷键 | 作用 |
| --- | --- | --- |
| Review Stream: Start at Cursor | `Ctrl+Alt+G` | 询问指令，从当前光标插入 |
| Review Stream: Start in New File | `Ctrl+Alt+Shift+G` | 新建未保存文件再生成 |
| Review Stream: Pause / Resume | `Ctrl+Alt+;` | 暂停或继续 |
| Review Stream: Stop | `Ctrl+Alt+X` | 停止并丢弃缓冲区 |
| Review Stream: Speed Up | `Ctrl+Alt+=` | 提到下一档速度 |
| Review Stream: Speed Down | `Ctrl+Alt+-` | 降到上一档速度 |
| Review Stream: Toggle Instant Speed | `Ctrl+Alt+I` | 切换即时写入 |
| Review Stream: Pause |  | 只暂停 |
| Review Stream: Resume |  | 只继续 |
| Review Stream: Set API Key |  | 保存密钥 |
| Review Stream: Clear API Key |  | 删除密钥 |
| Review Stream: Clear AI Highlights |  | 清除高亮 |
| Review Stream: Show Output |  | 打开日志 |
| Review Stream: Show Architecture | `Ctrl+Alt+M` | 打开或聚焦架构图 |
| Review Stream: Rescan Workspace For Graph |  | 重新扫描工作区源码，补进图里 |
| Review Stream: Run LLM Risk Review |  | 把已生成片段再送给模型，补充风险说明 |

速度档位是 10、20、40、80、150、300、600、1200、2400、5000 字符/秒。侧边栏滑块可以取中间值（10–2000）。每次写入是一次独立的撤销步骤，所以生成过程中按一次撤销会先停住，再逐段撤回。

状态栏文案：

- `Review: generating · 80 ch/s`：正在生成，可能还显示缓冲区里还没写出来的长度
- `Review: paused`：已暂停
- `Review: done`：模型结束且缓冲区已写完
- `Review: stopped` / `Review: error`

## 暂停、编辑、继续

生成时的数据流是：

```text
模型流式输出 → 重叠过滤 → 速度缓冲区 → 定时器按速度写入编辑器
```

1. **开始**。记录光标偏移。光标前的文本和光标后的文本一起放进第一条请求。系统提示要求模型只输出要插入的原文，不要解释，也不要重复光标两侧已经存在的内容。
2. **速度**。上游可以一下子把很多令牌推进缓冲区。定时器默认约每 50ms 醒一次，按 `charsPerSecond` 取出整数个字符；不足 1 个字符的零头留到下一次，所以慢速度也不会卡住。Instant 模式每个刻度取走全部缓冲。
3. **暂停**。状态变为 paused，写入停止。如果请求还在飞，用 `AbortController` 中止它，不再继续读流。缓冲区先保留。
4. **你改了文件**（暂停时，或生成过程中）。任何不是扩展自己写入的文档变化都会：
   - 丢掉还没写进编辑器的缓冲；
   - 按编辑位置平移「生成区域」的起止偏移（区域末尾是右重力，所以你在区域末尾打的字会留在续写点之前）；
   - 把生成中的会话立刻暂停并中止上游；
   - 高亮只覆盖仍然没被你改过的 AI 区间。你在中间插入或替换的文字不再高亮。
5. **继续，且你没改文件，缓冲区里还有字**。先把这些字按当前速度写完。写完后，如果上游是被暂停中止的（而不是模型自己结束），再发一次续写请求。
6. **继续，且你改过文件，或缓冲区是空的但请求被中止了**。用当前文档重新组请求。

续写的系统提示大意是：当前文件是唯一事实来源；只输出光标处要插入的续写；不要重复光标前的内容；不要重写光标后的内容；不要把用户删掉的文字加回来；如果指令已经完成，就什么都不要输出。

用户消息里用标记包住两段文本（标记只出现在提示里，不会写进文件）：

```text
<<<REVIEW_STREAM_BEFORE>>>
<光标前的全部文本，含这次已经写入以及你改过的内容>
<<<END_REVIEW_STREAM_BEFORE>>>

<<<REVIEW_STREAM_AFTER>>>
<光标后的文本>
<<<END_REVIEW_STREAM_AFTER>>>
```

插入点是生成区域的末尾，不一定是文件末尾。所以模型看到的是「在这两段之间插入什么」，扩展也只在这个位置插入。

### 重叠是怎么剥掉的

模型经常把提示里的前缀又输出一遍，或者套一层 ` ```typescript `。写入前有一个过滤器：

- 如果输出的开头仍然可能是「整个前缀」或「前缀末尾某一段」的复制，就先扣住不写。
- 一旦后续字符对不上，就确认重叠长度。至少 8 个字符，或至少包含一个换行的整段，才会被删掉。更短的巧合（比如文件恰好以 `}` 结尾，模型也要写 `}`）会保留。
- 回复开头的 `Here's the continuation:`，以及带语言标记的 Markdown 代码围栏，会被去掉。单独的 ` ``` ` 会保留，避免破坏 Markdown。
- 模型如果在结尾又抄了一遍光标后的文本，会从「已写入 + 还在缓冲区」的末尾裁掉。已经写进编辑器的那一段也会删掉，但只在你还没编辑过的时候做这件事，避免误删你的修改。

你在句子中间编辑时，过滤器不会试图把旧缓冲对齐到新文本上。那些令牌直接丢弃，下一请求只看编辑后的文件。

提供方接口在 `src/provider/types.ts`。现在有 OpenAI 兼容实现和 mock。以后要加 Anthropic，只要再实现一个 `stream()` 返回文本增量的类，会话和编辑器不用改。

## 架构图

生成开始时（`reviewStream.planFirst` 为 true）先发一次只要求 JSON 的请求，描述将要写的文件、函数和调用关系。解析失败也不影响后面写代码。

图的另一半来自本地解析，不调用模型：

- 当前文档里的 `function` / `class` / `def`，以及 import、函数之间的调用
- 工作区里最多 30 个源文件（跳过 `node_modules`、`dist`、`out`），用 **Review Stream: Rescan Workspace For Graph** 可以重扫

每个文件是一列，函数和类排在文件下面。状态：

- 虚线 **planned**：计划里有，代码里还没出现
- 实线 **present**：已经解析到
- 描边 **writing**：光标（已写入文本的末尾）正落在这个符号里

风险会涂到覆盖这段代码的节点上，high 为红，medium 为黄。点击节点：若路径在工作区里就打开那个文件，否则留在正在生成的文档，并跳到符号起始位置。

## 风险提示

规则在 `src/risk/rules.ts`，只扫**这次生成的区间**，注释里的字不算。每写一块就重新扫。

| 规则 | 默认级别 | 看什么 |
| --- | --- | --- |
| `hardcoded-secret` | high | 赋值里的长密钥、`AKIA…`、私钥头。`changeme`、`example`、`process.env` 不算 |
| `eval-exec` | high | `eval(`、`new Function(`、Python 的 `exec(` |
| `shell-injection` | high | `execSync`、`child_process.exec`、`os.system`、`shell=True`、`Runtime.exec` |
| `sql-concat` | high | 同一行里 SQL 关键字和字符串拼接 |
| `unsafe-deserialize` | high | `pickle.loads`、`yaml.load`（不含 `safe_load`）、`unserialize`、`readObject` |
| `tls-verify-disabled` | high | `rejectUnauthorized: false`、`verify=False`、`NODE_TLS_REJECT_UNAUTHORIZED=0` |
| `file-deletion` | high / medium | `rm -rf`、`rmtree` 为 high；`unlink`、`os.remove` 为 medium |
| `exception-swallow` | medium | 空 `catch`、`except: pass` |
| `network-call` | medium | `fetch`、`axios`、`requests.*`、`http.request` |
| `dependency-install` | medium | `npm install`、`pip install`、`go get` 等 |

命中后三处同时出现：文字底色、悬停说明、Problems 诊断（high 是 Error，medium 是 Warning）。来源是 `Review Stream`。

`reviewStream.autoPauseOnRisk` 默认 `high`。同一次生成里，同一处风险只自动暂停一次；你改完再继续，新的位置仍会再暂停。Mock 示例故意包含一把假密钥，所以默认会在 `loadConfig` 处停住。

可选的模型复查（`reviewStream.llmRiskReview`，或命令 **Run LLM Risk Review**）把已生成片段再送一次，要求只返回 JSON 说明。这些说明和本地规则叠在一起，偏移对不上的会被丢掉。

## 开发与测试

```bash
npm install
npm test
npm run compile
```

测试用 Vitest，不启动 VS Code，覆盖：

- 缓冲区：分块取出、丢弃、CRLF 和 emoji（代理对）不被从中间切开
- 速度控制器：小数进位、一秒钟的总量、instant、加减档
- 重叠剥离与流式过滤器：前缀回声、短重叠保留、代码围栏、光标后文本
- 续写提示：包含原始指令和当前前后文，并要求只输出续写
- 生成区域与 AI 高亮区间如何跟随编辑
- 暂停后的三种继续计划：接着写缓冲、从编辑后的文件续写、已经完成
- SSE 解析和 OpenAI 兼容客户端（用假的 `fetch`）
- 风险规则：密钥、eval、命令执行、SQL 拼接、反序列化、TLS、空 catch、删文件、网络、装包；占位符和注释不误报；自动暂停的级别
- 架构图：从源码抽出函数和调用，解析计划 JSON，写入过程中切换当前节点，并把风险标到节点上

核心逻辑在 `src/session/` 和 `src/promptFormat.ts`，不依赖 `vscode` 模块，所以这些测试可以在普通 Node 里跑。

### 目录

```text
src/extension.ts           激活、注册命令
src/reviewController.ts    把会话接到编辑器、状态栏和装饰
src/promptFormat.ts        首包提示与续写提示
src/session/buffer.ts      未写入的文本队列
src/session/speed.ts       字符/秒与 instant
src/session/echo.ts        重叠检测
src/session/sanitize.ts    流式去重、围栏和套话
src/session/session.ts     暂停 / 编辑 / 继续的状态
src/session/ranges.ts      偏移与高亮区间
src/provider/openai.ts     OpenAI 兼容流式客户端
src/provider/mock.ts       本地试用（含一份带风险示例的计划）
src/graph/                 计划、源码解析、布局、图表面板
src/risk/rules.ts          本地风险规则
src/insights.ts            把当前文本收成图和风险列表
```

## English

Review Stream streams an OpenAI-compatible chat completion into the editor through a speed-limited buffer. Pause aborts the HTTP request. Edits discard anything not yet written. Resume sends the original instruction plus the current file and asks for only the continuation, then strips a duplicated prefix or a copied suffix. A side panel shows an architecture graph from a JSON plan plus a local parse of the file and workspace; the node under the cursor is highlighted and clickable. Local rules flag risky spans with decorations, hovers, and Problems entries, and can pause on high severity. Set `reviewStream.provider` to `mock` to try it without a key (the sample includes a fake API key so the default auto-pause fires), or run **Review Stream: Set API Key** and point `reviewStream.baseUrl` / `reviewStream.model` at any `/chat/completions` server. Press F5 to launch the extension host, or `npx vsce package --allow-missing-repository` to build a VSIX. `npm test` covers the buffer, speed, overlap, continuation, risk rules, and graph.

## License

MIT
