# Verified Workflow

将带类型的 Mermaid 流程图作为 agent 工作流：支持串行、并行、验收分支、失败暂停和 HTML 报告。

此 skill 内置自包含 JavaScript 引擎，运行只需 Node.js 18 或更新版本，无需安装 npm 包。

## 安装

通过 skills.sh 的官方 CLI 安装（按提示选择目标 agent）：

```bash
npx skills add weaigc/vw --skill vw
```

运行中，助手会在每个步骤切换时发送文字状态和流程图。长步骤每 30 秒检查一次并汇报，T3 Code 使用聊天附件显示流程图。其他宿主无法内嵌时仍可通过文字跟踪。

安装器的 Node.js 版本要求以 skills CLI 为准；skill 引擎本身支持 Node.js 18+。也可以将本仓库完整放入你的 agent 支持的 skills 目录，保持目录名为 `vw`：

```bash
git clone https://github.com/weaigc/vw.git <你的skills目录>/vw
```

入口是 `SKILL.md`，运行脚本是 `scripts/dw.cjs`。请保留这两个文件的相对位置。

## 使用

先将 `DW_CLI` 设为该 skill 内脚本的绝对路径，再切换到目标项目目录执行：

```bash
export DW_CLI="/absolute/path/to/vw/scripts/dw.cjs"
node "$DW_CLI" --help
node "$DW_CLI" create "你的任务描述" --json
node "$DW_CLI" doctor workflow.md --json
node "$DW_CLI" status workflow.md --json
node "$DW_CLI" list --json
node "$DW_CLI" save workflow.md --name my-flow --description "适用场景说明" --tags "tag1,tag2" --json
node "$DW_CLI" export my-flow --out copy.md
node "$DW_CLI" run my-flow --json
```

`create` 生成用于编写工作流的提示词，之后由 agent 编写 Markdown 定义。`run` 输出当前节点的任务和 attempt ID；agent 完成任务后通过 `submit` 交付产物及验证命令，再继续推进。完整格式、并行、验收及暂停协议见 [SKILL.md](SKILL.md)。

启动时运行 `run workflow.md --json`，直接进入第一步并展示 `imagePath` 指向的 SVG。后续推进或提交后，使用 `status <session-id> --image --json` 刷新图片。流程结束时直接展示最后一次 run 返回的 SVG。需要查阅执行明细时可按需使用 `view`。

程序统一分配：黄色「✅」、灰色「⏳」、蓝色「🔄」、红色「❌」；暂停或阻塞标红并写「🚧」，跳过标灰并写「⏭️」。只有推进时通过验证并封存证据才将执行节点标为完成，提交通过草稿仍显示进行中。

试用示例：先把 [examples/basic.md](examples/basic.md) 复制到项目目录，再运行 `doctor` 和 `run`。示例不会自动执行任务；由 agent 或使用者完成节点提示中的工作。

连续两次验收失败会暂停。默认等待使用者决定后，通过 `--choice retry` 或 `--choice stop` 恢复或结束。使用者已要求目标模式时，可依据该既有授权自主诊断、修正并选择重试，在 `--reason` 中记录依据，无需重复询问。

## 升级到 2.0.0

- 通过提交必须在 `--context` 中提供节点声明的 `outputs`；缺少 `inputs` 会阻止派发。失败提交仍可省略产物和输出。
- 并行子任务从 1 开始显示，重试时编号稳定。只重试失败或证据失效的子任务；复用成功结果前校验封存哈希，保留历史记录。`slotResults` 提供按子任务编号排序的汇总。
- `requiredText` 支持工作流定义的必备证据；提交和推进都会检查。会话更新使用锁和原子写入。
- 验证命令使用精确白名单，不再支持 `node`、`python3`、`find`、`jq` 或绝对可执行文件路径。请在获授权的工作环境中执行项目测试，再提交日志作为证据。

## 2.1.0 本地增强

- `## Budget` 限制总访问和单节点访问，耗尽后持久暂停；通过带 `--reason` 的 `run --session ID --budget '<json>'` 显式提高限额，不清空历史，也不能解除验收失败暂停。
- judge 回退按图可达性识别，第二次回退先暂停，再通过使用者选择或目标模式下已获授权的重试决策继续；中间修复节点通过不会清零审核重试次数。
- `### Acceptance` 逐项声明行为要求，`submit --coverage` 提交每项证据。`### Checks` 使用 `:: verify: {"check":"test","args":[...]}`，引擎在提交和推进时执行白名单检查；不支持 shell `:: run:` 或内联 `:: test:`。
- 每次 `run` 返回从执行记录派生的只读 `plan`；HTML 也显示计划、覆盖证据和草稿状态。
- doctor 明确诊断未知元数据、重复标题和不支持的控制语法；报告禁止覆盖状态、产物或输入工作流，包含路径别名和硬链接。
- 保留内置 JS 和固定版本，默认本地运行，不自动更新或上传。运行中改计划、心跳租约和自动回收残留锁尚未加入。

## 2.1.1 目标模式

当使用者要求“目标模式 / goal mode”“自主完成”或“全程自主”时，后续任务持续自主判断、执行、修复和验证，直到目标达成且验证通过；该偏好在当前会话中保持，直到使用者修改或撤销，并保留在上下文交接中。

遇到凭据、授权或环境阻塞时，主动寻找并尝试所有当前可用、已获授权的解决路径；全部失败或确认不可行，且没有其他工作可推进时才暂停。记录尝试过程和实际阻塞，保留进度；等待或阻塞不算完成。

常规选择、可行的失败修复重试和合理的有限预算增加可使用既有自主授权，并通过 CLI 记录决策。仍遵守任务范围、明确资源限制和权限边界，保留验收检查与执行历史。本次更新仅涉及 skill 指令与说明，内置引擎版本仍为 2.1.0。

## 2.2.0 程序生成流程图

- `status <file.md|session-id> [--json]` 生成只读 Mermaid 状态图；执行前可以展示全部未开始的流程，不创建会话或执行节点。
- `run`、成功的 `submit` 和 `view --json` 返回统一的 `display`（`markdown`、`mermaid`、`legend`、`nodes`、`phase`），普通文本输出直接包含可展示的 Markdown。
- 颜色和 emoji 由程序按执行记录生成，AI 不自行改写；区分失败、重试、暂停、停止、跳过和真正完成。HTML 报告复用相同 Mermaid。

## 3.1.0 流程列出、自动发现与复用

- `vw` skill 会在新建流程前主动引导 AI 先运行 `list --json` 检索已保存流程与历史流程，根据 `title`、`description`、`tags`、`subject` 与 `stages` 自动判断直接复用、导出微调复用或新建。
- `list`（别名 `ls`）将 `~/.dynamic-workflow/workflows` 收藏模板置顶，并与 `~/.dynamic-workflow/sessions` 历史流程按 `workflowId` / `flowVersion` 去重合并，支持 `--source all|saved|sessions|dir`、`--dir <path>`、多关键词 `--search "<query>"`、`--limit <n>`。
- `save <target> [--name <name>] [--description "..."] [--tags "a,b"] [--force]` 将校验通过的 `.md` 文件或历史会话保存到本地流程库，自动补全 `workflowId` 并可写入复用说明和标签（不修改原文件）。
- `export <target> [--out <path>]`（别名 `show`）查看或导出工作流 Markdown 以便按新任务定制。
- `run`、`status`、`view` 支持直接按已保存名称、`workflowId` 或 `session:<id>` 复用流程；裸 16 位 hex 会话 ID 在 `run` 中会明确提示区分 `--session <id>` 推进与 `session:<id>` 新开会话。

## 验证

```bash
node tests/smoke.cjs
node tests/features.cjs
node tests/display.cjs
node tests/library.cjs
```

测试在临时目录执行，覆盖独立运行、验证失败、串行验收、分支、并行等待、失败暂停、恢复和停止，不使用你的正式会话目录。

## 报告与运行条件

CLI 本身不需要网络。HTML 报告的图表从 jsDelivr 加载 Mermaid，显示图表需要网络。验证命令在本机执行，工作流仍需遵守用户授权的文件与外部操作范围。

默认会话存储在 `~/.dynamic-workflow/sessions`（可通过 `DW_SESSIONS_DIR` 指定），收藏工作流库存储在 `~/.dynamic-workflow/workflows`（可通过 `DW_WORKFLOWS_DIR` 指定）。

许可证：[MIT](LICENSE)。内置依赖的版权说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

交付报告或调研结论时（包括只要求给出结论的调研），优先提供可交互的 HTML 文件，并在最终回复中附上链接。可按内容加入证据展开或结果筛选；用户指定格式时，以指定格式为准。
