---
name: vw
description: Plan and run staged tasks with explicit acceptance checks and evidence for each handoff. Automatically discovers and reuses matching saved or historical workflows before authoring new ones. Use for verifiable multi-step execution, repeatable workflows, recovery after failed checks, or running an existing Dynamic Workflow Markdown definition.
---

# Verified Workflow

Use a typed Mermaid flowchart to define the steps, the evidence each step must
produce, and the checks required to advance. The bundled Dynamic Workflow CLI
tracks execution and renders the current plan as SVG.

## Find and reuse saved workflows first

Before calling `create` or authoring a new workflow from scratch, check whether
a suitable saved or historical workflow already exists:

1. Run `node "$DW_CLI" list --json` (and optionally `--search "<keywords>"` or
   `--source saved`). Saved workflows in `~/.dynamic-workflow/workflows` are
   ranked first, followed by deduplicated historical workflows.
2. Match the user's request against each entry's `title`, `description`, `tags`,
   `subject`, and `stages`. Inspect promising candidates with
   `node "$DW_CLI" show <ref>` if needed.
3. Choose the cleanest reuse path and tell the user which workflow was matched:
   - **Direct reuse**: If a saved or historical workflow already matches the
     recurring task with the same scope and checks, run it directly with
     `node "$DW_CLI" run <ref> --json`.
   - **Adapt & reuse**: If an existing workflow has a strong structure, gates,
     and acceptance checks but needs updated `## Task scope` (`originalRequest`,
     `subject`, `targetRoot`) or parameters, export a copy via
     `node "$DW_CLI" export <ref> --out <new-workflow.md>`, adapt it, validate
     with `doctor`, and run it.
   - **Author fresh**: Only run `create "<request>"` and write a new workflow
     when no saved or historical workflow fits.

When the user asks to save a workflow for reuse (or confirms keeping a
repeatable workflow), save it with a concise `--description` (stating *when* to
use it) and `--tags` so future tasks discover it automatically via `list`:

```bash
node "$DW_CLI" save <workflow.md|session-id> --name <slug> \
  --description "When to reuse this workflow" --tags "tag1,tag2" --json
```

## Choose a task route

When authoring a workflow, run `create "<request>"` for the task routes and their
evidence requirements. Identify an ambiguous subject before selecting a route.
Use investigation for questions, bug fix for defects, feature for new behavior,
refactoring for behavior-preserving changes, and performance for measured
improvements. Translate the chosen route into named Acceptance items. Combine
stages for mixed tasks and keep small workflows short. This guidance is built
into the CLI and works without a separate pstack installation.

Before starting a search-and-chart workflow, check the diagram for two stages:
evidence collection and synthesis or visualization. If there are independent
evidence tracks with separate deliverables, use an `exec-parallel` node to
collect them concurrently when authorized, then a separate synthesis node that
consumes their results. For example, one subtask checks the historical series
and another checks an independent benchmark and its definitions. Use one
execution node only when the work has no meaningful evidence handoff. If a
stage is long, run `status <session-id> --image --json` after a material
progress event and embed the returned SVG in a user-visible update.

## Goal mode (目标模式)

When the user explicitly requests "目标模式", "goal mode", "自主完成", "全程自主",
or otherwise asks to complete work autonomously, treat that as a standing instruction for this and subsequent
user-assigned tasks in the current conversation until they change or revoke it.
Preserve this instruction in context handoffs and compaction summaries.

For each task, independently choose an approach, execute it, inspect results,
repair failures, and verify the requested outcome. Continue until all requested
deliverables and relevant acceptance checks are complete. Do not stop at a plan,
intermediate milestone, or routine decision to ask whether to continue. Give
progress updates while working; they do not end execution. Completion is defined
by the user's requested scope, without inventing additional work.

Use the existing authorization and available evidence to resolve routine
decisions, including a `human` node whose choice the user has delegated. Record
the actual standing instruction and the agent's decision in the CLI `--reason`;
do not represent the decision as a new user reply. Reserve new `human` nodes for
information or approval that genuinely must come from the user.

Treat blockers as work to resolve. Missing credentials, missing authorization,
and a failed approach do not by themselves end execution. First inspect the
failure evidence and task-relevant configured access, repair environment or
dependency problems, try another authorized approach that preserves the target
outcome, or initiate the supported sign-in or approval flow. Use the host's
secure input flow for secrets. Change approaches based on evidence rather than
repeating an unchanged failing action. Use only access legitimately available
for the task; do not invent credentials, grant yourself missing consent, or
bypass enforced approval controls.

Before pausing for a blocker, actively discover and exhaust all currently
available, authorized ways to reach the requested outcome. Inspect relevant
documentation, configured access and tools, repair recoverable failures, and
try each distinct feasible alternative. One failed method, missing credential,
or pending approval is not enough to conclude the goal cannot progress. For
each alternative, establish that it failed or is demonstrably unavailable;
do not claim an untried feasible method has been exhausted.

While a dependent action awaits indispensable input or approval, continue all
independent authorized work and keep looking for alternatives. Pause only when
all available authorized routes have failed or are demonstrably unavailable
and no remaining work can advance the goal. Report the exact blocker, attempted
methods and results, and the smallest external action needed; preserve progress
so work can resume. A blocked or waiting goal is incomplete, never a successful
finish. Otherwise, continue until the requested outcome is achieved and
verified. Honor user instructions to pause, stop, or change the goal. Goal mode
preserves task scope, explicit resource limits, permission boundaries, and
verification requirements.

## Publish live progress while the workflow runs

Use the live, user-visible progress channel. Tool output and the final answer
do not count as live updates. Send a plain-text update alongside the first
diagram and each state change so the user can follow even if the diagram does
not render.

1. Call `run` separately from the work it dispatches. Read the returned
   `imagePath`, or obtain one with `status <session-id> --image --json`.
2. Before starting that work, send the step name and its current state.
   Attach the generated SVG using the host's actual rendering tool. In T3 Code,
   wrap the absolute SVG path in an HTML `<img>` with `max-width:100%;height:auto`.
   Pass that HTML to `html_preview`, then call `html_render` with the same HTML
   and the returned content height. Check that it returned an attachment ID
   before dispatching the work. Repeat for each changed state, including final
   and blocked states. A Markdown image with a local path is not a T3 attachment.
   If the renderer is unavailable or fails, include a clickable SVG link and
   the CLI's `display.markdown`, then continue. Keep each SVG at a distinct path.
3. For work that may exceed 30 seconds, start it with a short initial yield
   and regain control at least every 30 seconds while it runs. Use bounded
   waits or the host's asynchronous progress facilities. Report what has
   finished, the latest finding, or what is still running and for how long.
   A still-running update is useful even when the command has produced no
   output. Do not restart the work just to get a progress update.
4. After a result, retry, pause, or failure, publish the new state before
   dispatching the next action or ending the turn. Send terminal state text in the final answer as well, so it survives hosts that collapse progress. Use `status --image --json`
   when the last command did not return an SVG. If execution is scheduled
   for later, report the next run time and stop sending live updates until
   execution resumes. Publish the final state after the last `run`.

Use a new diagram when the workflow state changes. Plain-text updates suffice
between state changes. Use observed evidence, not invented percentages.
Include earlier diagrams in the final reply only when the user requests a recap.

For authoring-only previews, use `status workflow.md --image --json`.

`status` never advances a session. With `--image` it writes an SVG in a fresh
temporary directory. A passing draft stays in progress until `run` verifies
and seals it. At the end, embed the final SVG returned by `run`. Use `view` only when the user requests a session report.

Automatically start work within the user-authorized scope. Authoring-only
requests end with the validated definition and generated preview. Respect any
required approval or explicit instruction to wait.

For bug-fix workflows, declare the reproduction artifact key as an output of
the reproduction step. In the repair node's metadata, set `reproductionInput:
reproPath` and include that key in `inputs: [reproPath]`. The existing path
validation requires the key on every incoming path. An optional `premise:`
line records a shared assumption. On repeated failures, inspect the returned
confirmation, test the assumption, and include the observation in the decision
reason. Budget pauses concern visit limits.

### Adjust the plan when the task diverges

If new instructions or findings change the remaining steps, dependencies, or
acceptance criteria, stop dispatching affected steps and revise the workflow
Markdown to match the actual task. Use an existing branch when it already
covers the change. Routine refinements within a node can stay in that node.

Before a session starts, revise the draft. During execution, create a revised
workflow file and start a new session for the remaining work. Preserve the
original session and its audit trail. Reference its session ID and reuse
verified artifacts that still meet the revised criteria. Define how those
artifacts enter the new flow, including a validation or import step if needed
to produce declared inputs. Keep the original workflow snapshot and session
JSON intact.

Start the revised plan with `run <revised.md> --json` and embed its SVG.
Continue using the prompts, acceptance
checks, and branches returned by the engine. Changes within the authorized
scope can proceed immediately. Significant scope changes require clarification.

### Program-owned display states

The program derives colors and labels from the execution ledger:

- Yellow **✅**: validated and sealed execution, or a completed control node.
- Gray **⏳**: no execution yet.
- Blue **🔄**: active work or a pending passing draft.
- Red **❌**: an outstanding recorded failure; a fresh retry returns to blue.
- Red **🚧**: budget pause or blocked work, not an invented failure.
- Gray **⏭️**: a branch that is no longer reachable, not completed work.

The `display.phase` also distinguishes finished work from stopped or paused,
incomplete sessions. Presentation uses safe generated node aliases and escaped
labels. It never changes executable node types, acceptance rules, or stored state.

## CLI

The engine ships in `scripts/dw.cjs`, bundled with this skill. Resolve the
directory containing this `SKILL.md`, then set `DW_CLI` to the absolute path of
that script. Run it from the user's target directory so relative workflow and
artifact paths refer to the user's project. Node ≥ 18 is required; no npm install
is needed. The `.cjs` suffix also works inside projects using ES modules.

```bash
node "$DW_CLI" <command>
```

| Command | Purpose |
|---------|---------|
| `create "<description>"` | Generate a workflow-authoring prompt |
| `doctor <file.md>` | Validate structure; generate a local `workflowId` |
| `list [options]` (alias `ls`) | List saved workflows (`~/.dynamic-workflow/workflows`) and deduplicated historical workflows |
| `save <target> [--name <name>] [--description "..."] [--tags "a,b"]` | Save a workflow file or historical workflow into the reusable library with discovery metadata |
| `export <target> [--out <path>]` (alias `show`) | Print or export a saved or historical workflow Markdown definition |
| `status <target>` | Print the program-generated Mermaid status diagram for a file, saved name, `workflowId`, or session ID; read-only |
| `run <target>` | Start a new session from a file, URL, saved name, `workflowId`, or `session:<id>` |
| `run --session <id>` | Advance after submitting handoff + acceptance |
| `run --session <id> --choice "<branch>"` | Apply a branch at a `judge` / `human` gate |
| `run --session <id> --budget '<json>' --reason "..."` | Raise a paused visit budget after the user authorizes it |
| `submit ...` | Deliver handoff + acceptance via CLI (agent never edits JSON directly) |
| `view <target>` | Generate HTML flow preview (file, saved name, `workflowId`) or full session report (`session-id`) |

## Node types

| Declaration | Type | Behavior |
|-------------|------|----------|
| `START["Start"]:::start` | `start` | Auto-advances |
| `READ["Read files"]:::exec` | `exec` | Pauses; outputs prompt; needs handoff + acceptance |
| `WORK["Parallel checks"]:::exec-parallel` | `exec-parallel` | Returns N parallel subtasks for the host to dispatch; retries failed subtasks |
| `CHECK{"Quality ok?"}:::judge` | `judge` | Sub-agent adjudicates; apply exact branch + reason |
| `INPUT["Choose approach"]:::human` | `human` | Pauses for user input, unless the user has delegated this routine choice |
| `DONE["End"]:::end` | `end` | Terminates the session |

## Workflow file format

````markdown
# Title

## Task scope
originalRequest: "..."
subject: ...
targetRoot: /absolute/path
mode: analysis | implementation
workflowId: wf_<hash>   ← doctor writes this automatically

## Budget
max_total_visits: 300
max_node_visits: 25

```mermaid
flowchart TD
    START["Start"]:::start
    ANALYZE["Analyse codebase"]:::exec
    CHECK{"Report complete?"}:::judge
    FIX["Fix gaps"]:::exec
    DONE["End"]:::end

    START --> ANALYZE
    ANALYZE --> CHECK
    CHECK -- pass --> DONE
    CHECK -- fail --> FIX
    FIX --> CHECK
```

## ANALYZE
<!-- thinking: high
outputs: [reportPath]
requiredText: ["## Findings", "## Sources"]
-->
<prompt text — dispatched verbatim to a sub-agent>

## CHECK
<!-- thinking: medium -->
<judge prompt>

### pass
Criteria for the pass branch.

### fail
Criteria for the fail branch.

## FIX
<!-- thinking: medium
inputs: [reportPath]
outputs: [reportPath]
-->
<prompt text>
````

### Node front-matter (optional HTML comment at top of `## NodeId` section)

```html
<!-- thinking: low|medium|high
inputs: [key1, key2]
outputs: [key3]
parallel: 3
slotResults: results
requiredText: ["## Evidence"]
-->
```

- **`thinking`**: hints the dispatching agent to set reasoning effort accordingly
- **`inputs`**: keys this node reads from accumulated context. `doctor` checks all incoming paths; runtime refuses dispatch or a gate choice when required keys are absent, without persisting a partial transition.
- **`outputs`**: keys every passing handoff must supply in `--context`, including each parallel subtask. Checked at submission and advancement; rejected submissions can be corrected on the same attempt. Accepted values merge into session context. Contracts check own-key presence, without imposing value types; an explicit JSON `null` counts as present.
- **`parallel`** sets the number of subtasks for `exec-parallel` (default 2).
- **`slotResults`** publishes an ordered array of `{slot, artifacts, context}` under the given key after all subtasks pass. The engine generates it; workers supply only their declared `outputs`. Downstream nodes can declare that key in `inputs` and use `{{results}}` to insert the JSON array into their prompt.
- **`requiredText`** declares case-sensitive literals that must appear across the submitted text artifacts. The engine runs these checks at submission and again before advancing. Use them for observable requirements such as a section heading. Use a judge to determine whether the evidence supports the conclusion.

### Acceptance coverage and declared checks

Execution nodes can declare observable criteria and verification commands:

````markdown
## WORK
Produce the authorized result and run its behavioral tests.

### Acceptance
- [behavior] The requested behavior is demonstrated.
- [regression] Relevant existing behavior still works.

### Checks
- [log] Test log exists :: verify: {"check":"test","args":["-f","/absolute/test.log"]}
````

Supply coverage through `submit --coverage '[{"id":"behavior","evidence":"..."},{"id":"regression","evidence":"..."}]'`. Missing, duplicate, unknown or empty evidence blocks a pass; each parallel subtask supplies its own coverage. Without explicit `[id]`, IDs are `a1`, `a2`, etc. for acceptance and `c1`, `c2`, etc. for checks. `run` returns the resolved IDs in `output.acceptanceItems` and `output.checks`, and includes acceptance IDs in the worker prompt. A fail submission can omit coverage. Coverage is a completeness check; independently inspect whether each reference establishes the actual requested behavior.

The engine executes every declared check at submission and again before advancement, including revalidation of retained parallel successes. Results are sealed with `executedBy: "runtime"`; worker claims cannot replace them. The same command allowlist, argv handling and 10-second timeout as `--verify` apply. Supported JSON keys are `check`, `args`, `label`, `expected_exit`, `expected_min`, `expected_pattern`. Commands run in the CLI working directory; use absolute artifact paths. `--verify` is optional when the workflow supplies checks or `requiredText`. Run project test suites in the authorized worker environment and submit their logs and behavioral evidence.

`### Steps`, shell `:: run:`, inline acceptance `:: test:`, and `update` are unsupported. Doctor rejects unsupported control syntax, unknown or duplicate node metadata, and malformed lists/commands. Unknown top-level sections produce warnings. Other prose subsections on execution nodes remain in the dispatched prompt, including fenced examples. Session state is changed through CLI commands, not direct JSON edits.

### Visit budgets and plan view

The optional `## Budget` declares both `max_total_visits` and `max_node_visits` as nonnegative integers. Defaults are 300 total visits and 25 per node; `0` disables the corresponding limit. Start/end nodes and retry entries count as visits; polling a pending node does not. A limit is checked before entering the next node or opening its attempts.

An exhausted budget persists a pause with `output.type: "paused"`, `output.nextAction: "raise-budget"` and `finished: false`. Show the actual usage and limits to the user. After their authorization, resume with increased limits and a reason:

A standing autonomous-completion instruction can authorize a proportionate,
finite increase needed for the remaining work within the user's resource limits.
Record that instruction and the justification in `--reason`, then continue
without asking again. Keep finite budgets; investigate repeated lack of progress
instead of repeatedly raising limits without a viable next step.

```bash
node "$DW_CLI" run --session <id> \
  --budget '{"max_total_visits":600,"max_node_visits":50}' \
  --reason "<actual user instruction>" --json
```

Both values are required; limits may only increase, and they must admit the pending visit. This records the decision, preserves counters and sealed history, and resumes without replaying accepted work. `--choice stop` ends the session. `--choice retry` cannot release a budget pause; `--budget` cannot release an execution or judge failure pause. Do not edit frozen workflows or create replacement sessions to evade a pause.

Each `run` returns a derived `plan` with node ID, label, type, visits and status: `doing`, `paused`, `blocked`, `done`, `todo`, or `skipped`. An unsealed passing draft remains pending work. Branches no longer reachable are marked skipped. The plan is derived from the graph and execution ledger, shown in text output and HTML reports, and never persisted as a second writable todo list.

## Independent second opinions

When the user asks for independent review or a second opinion, add an explicit
judge gate before acceptance. Use the same gate for hard-to-reverse changes
when an independent reviewer is available. Give a fresh reviewer with a
different provider's model, where available and permitted, the original brief,
the acceptance criteria, and the actual artifact and evidence. Ask for the
reviewer's own verdict and concrete observations before sharing the
implementer's verdict.

Record the reviewer and model when known, the reviewed revision or artifact,
the checks they performed, and any unresolved findings. A material finding
routes back to repair and fresh review. If the required reviewer cannot run,
record the blocker and report the independent review as pending. Re-running
checks or comparing artifacts yourself is useful evidence, and does not
satisfy a request for an independent reviewer.

## Execution loop

Start with `run` and embed its returned SVG. Use `doctor` separately when authoring or diagnosing a definition.

```
1. Optional: doctor workflow.md  # diagnose or write workflowId
2. run workflow.md --json      # → { sessionId, stateFile, output.type, output.prompt, output.attemptId }
3. Complete the visual publication checkpoint before executing or delegating every returned step.
4. submit --session <id> --attempt <id> --summary "..." \
           --artifact /abs/file --verify 'grep:["-c","pattern","/abs/file"]:{"expected_min":1}' \
           --verdict pass --evidence "..." [--context '{"key":"val"}']
   # engine executes --verify commands; rejects if any fail
5. run --session <id> --json   # validate drafts → advance to next node
6. For judge/human nodes:
     run --session <id> --choice "<branch>" [--reason "..."] --json
7. Repeat until output.type == "end"
8. Embed the final SVG from imagePath in the end response.
```

## submit command

The agent **never edits the session JSON directly**. Use `submit` instead:

```bash
node "$DW_CLI" submit \
  --session <id> \
  --attempt <id> \
  --summary "what was done" \
  --artifact /abs/path/output.md \
  --verify 'grep:["-c","## Introduction","/abs/path/output.md"]:{"expected_min":1,"label":"intro section"}' \
  --verify 'wc:["-l","/abs/path/output.md"]:{"expected_min":10,"label":"at least 10 lines"}' \
  --verdict pass \
  --evidence "independent review: scope matches, sections present, no unapproved writes" \
  --context '{"reportPath":"/abs/path/output.md"}'
```

**`--verify` format**: `"command:args_json[:opts_json]"`

```
grep:/abs/file                            → { check:'grep', args:['/abs/file'] }
grep:["-c","pattern","/abs/file"]         → with explicit args array
grep:["-c","pattern","/f"]:{"expected_min":1}
wc:["-l","/f"]:{"expected_min":10,"label":"desc"}
sha256sum:["/f"]:{"expected_pattern":"[0-9a-f]{64}"}
```

Allowed commands are `grep wc ls cat head tail diff stat sha256sum md5sum test file echo true false`. Run repository tests in the authorized worker environment and submit their log as evidence. When the node declares `requiredText`, `--verify` is optional. A rejected pass can be corrected and resubmitted using the same attempt ID. To record a worker failure, submit `--verdict fail` with a summary and evidence. That submission can omit artifacts and verification.

## exec-parallel

```mermaid
flowchart TD
    START["Start"]:::start
    WORK["Three parallel checks"]:::exec-parallel
    MERGE["Combine results"]:::exec
    DONE["End"]:::end

    START --> WORK
    WORK --> MERGE
    MERGE --> DONE
```

```markdown
## WORK
<!-- parallel: 3
outputs: [checkResult]
-->
Prompt text — dispatched to all 3 subtasks simultaneously.
```

`run` returns `parallelSlots` with stable zero-based subtask indexes (JSON field `slot`; display numbers start at 1) and attempt IDs for pending work. `parallelAttemptIds` is also available. Use the explicit subtask index when dispatching a retry. Dispatch only where the host and user authorize it. Submit each subtask independently:

```bash
# Parallel subtask 1
node "$DW_CLI" submit --session <id> --attempt <id0> ...
# Parallel subtask 2
node "$DW_CLI" submit --session <id> --attempt <id1> ...
# Parallel subtask 3
node "$DW_CLI" submit --session <id> --attempt <id2> ...
# advance once all subtasks are submitted
node "$DW_CLI" run --session <id> --json
```

All subtasks must pass before the engine advances. Successful subtasks carry over when a failed subtask receives a fresh attempt. Before reusing retained successes, the engine compares artifacts against their sealed hashes and reruns evidence and output checks. Missing, unreadable, modified, or otherwise invalid results require a fresh attempt for that subtask; unaffected subtasks remain retained and sealed history is preserved. Invalidation follows the same retry/pause rules as a failed parallel round. Legacy `outputs` retain their flat merge behavior. Use `slotResults` to preserve each subtask’s values when keys repeat.

## Failure and pause

CLI commands that update a session are serialized. If a process is forcibly killed while holding the lock, verify that no command is still using the session before removing the empty `<session-id>.lock` directory reported by the CLI. Session files are written atomically.

After **2 consecutive failed rounds** at the same node (`verdict: fail`, or parallel subtasks failing validation/revalidation), the engine persists a pause
and returns `retry` and `stop`. Without a standing autonomous-completion
instruction or an explicit delegated retry decision, ask the actual user which
action to take. With that instruction, diagnose the failure and choose `retry`
when a viable correction remains within scope and resource limits, recording
the standing instruction and correction in `--reason`. Continue through the CLI
without another confirmation. Do not invent a user response, repeat an unchanged
failing action indefinitely, or bypass the persisted pause by editing state.
Resolve external blockers using the goal-mode procedure above before reporting
one as unresolved; continue independent work and never claim completion while
the requested outcome is blocked. Apply the authorized decision through the CLI:

```bash
node "$DW_CLI" run --session <id> --choice retry --reason "<user instruction>" --json
# Or, if the user chooses to stop:
node "$DW_CLI" run --session <id> --choice stop --reason "<user instruction>" --json
```

Retry opens fresh attempts for outstanding work at the paused node. Stop records the decision and
finishes the session. Preserve previous attempts; never edit the session JSON.

Judge retry edges are detected by reachability: a branch whose target can return to that judge counts as a retry, regardless of label. The first retry follows the edge; the second pauses at the judge before dispatching repair. Its confirmation includes the pending branch. After an authorized `retry` choice, the engine follows that saved branch with a fresh repair attempt. Execution success between judge visits does not reset this counter; leaving the cycle or an explicit paused retry resets that judge's consecutive count. A budget increase preserves judge retry counts.

## Reports

For task reports and investigation findings, prefer a standalone interactive HTML
file whenever practical, including when the user asks only for research conclusions. Put the findings up front and use interaction where it
helps the reader, such as expandable evidence or filters for a long results table.
For each material finding, explain the observation, cite a specific source or test result, interpret its impact, and state any uncertainty that could change the conclusion. For implementation work, show a concrete before/after example and how to reproduce the check. For research, explain how sources were selected and where they disagree. Keep the main argument visible; When interaction helps answer the question, let the reader change a meaningful input, compare alternatives, or trace a claim to its source. Show how the answer changes using measured data or a clearly labeled model. Before submitting, trace each headline claim to its evidence and ensure the reader can act on the conclusion.
For HTML reports, support light and dark system themes with color-scheme and prefers-color-scheme. Check text, links, data tables, charts and interactive controls in both themes.
Submit the actual report as an artifact and link it in the final reply. Honor
the user's requested format. The session report from `view` documents execution;
the task report should answer the user's question.

`view` writes an HTML report. Its diagram loads Mermaid from jsDelivr, so diagram
rendering requires network access; CLI execution and report generation do not.
Reports show the derived plan, declared check results and acceptance coverage; unsealed passes are labeled as drafts. Session rendering holds the session lock and atomically replaces HTML. Output destinations cannot overwrite session files, referenced artifacts or the workflow being previewed, including symlink/directory aliases and hardlinks. Reports cannot be written inside the session state directory. Runtime execution has no automatic updates, uploads or cloud synchronization.

## Doctor static checks

`doctor` catches:
- Missing `:::TYPE` on nodes
- Missing `## NodeId` prompt sections for exec/judge nodes
- Missing `### BranchLabel` criteria sections for judge nodes
- exec nodes with more than one outgoing edge
- judge/human nodes with fewer than 2 labeled outgoing edges
- Required input keys missing along any reachable incoming path
- Unknown/duplicate metadata, unsupported control syntax and malformed budgets/checks/coverage declarations
- Missing parallel prompts and duplicate or empty gate branch labels
- `:::end` / `:::start` class name collisions with Mermaid reserved keywords (warning; generated displays use safe aliases)

## Reuse workflows

Use `list` (alias `ls`) to discover reusable workflows before authoring a duplicate flow. It ranks saved templates from `~/.dynamic-workflow/workflows` (`DW_WORKFLOWS_DIR`) ahead of deduplicated historical workflows from `~/.dynamic-workflow/sessions`, returning `title`, `description`, `tags`, `subject`, and `stages` for matching. Supports `--source all|saved|sessions|dir`, `--dir <path>`, multi-keyword `--search "<query>"`, and `--limit <n>`.

- Save a validated workflow file or historical session into the reusable library with discovery metadata:
  `node "$DW_CLI" save <workflow.md|workflowId|session-id> --name <slug> --description "When to use" --tags "a,b" [--force] --json`
- Run a saved or historical workflow directly as a fresh session:
  `node "$DW_CLI" run <name|workflowId|session:<id>> --json`
- Materialize a copy to customize `## Task scope` or parameters for a new task:
  `node "$DW_CLI" export <name|workflowId|session-id> --out new-workflow.md`

Bare 16-character hex session IDs are rejected by `run <target>` so advancing (`run --session <id>`) cannot be confused with starting a new run (`run session:<id>`).

## Environment variables

| Variable | Effect |
|----------|--------|
| `DW_SESSIONS_DIR` | Override sessions directory (default `~/.dynamic-workflow/sessions`) |
| `DW_WORKFLOWS_DIR` | Override saved workflow library directory (default `~/.dynamic-workflow/workflows`) |
