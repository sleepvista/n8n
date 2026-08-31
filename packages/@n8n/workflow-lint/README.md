# @n8n/workflow-lint

Static analysis for n8n workflow JSON. It reads a workflow the way the runtime
would and reports the mistakes that otherwise only surface mid-execution —
usually in production, usually on the one branch nobody clicked.

No runtime dependencies. It never executes a workflow and never needs the node
registry, so it runs anywhere a workflow JSON can be read: a pre-commit hook,
CI, an editor, or a review of a workflow someone pasted into a ticket.

## Usage

```bash
n8n-workflow-lint workflows/           # a directory, searched for .json
n8n-workflow-lint my-workflow.json --json
n8n-workflow-lint workflows/ --quiet --max-warnings 0
n8n-workflow-lint workflows/ --rule pinned-data=off
```

Exit codes: `0` clean, `1` problems found, `2` bad usage or unreadable input.

```ts
import { lintWorkflow, formatResult } from '@n8n/workflow-lint';

const result = lintWorkflow(workflow, { rules: { 'pinned-data': 'off' } });
console.log(formatResult(result, 'my-workflow'));
```

`lintWorkflow` treats its input as untrusted: a malformed workflow produces
findings, not exceptions. The only thrown error is an unknown rule id in
`options`, which is a mistake in your config rather than in the workflow.

## Rules

| Rule | Default | What it catches |
| --- | --- | --- |
| `broken-node-reference` | error | `$('X')` where `X` is not in the workflow. Suggests the closest existing name, since the usual cause is a rename. |
| `non-ancestor-reference` | error | `$('X')` where `X` exists but never runs before the referencing node. |
| `self-node-reference` | error | A node reading its own output. |
| `disabled-node-reference` | error | `$('X')` where `X` is disabled, so it produces no data. |
| `duplicate-node-name` | error | Two nodes sharing a name, making every reference to it ambiguous. |
| `dangling-connection` | error | A connection pointing at a node that is not in `nodes`. |
| `malformed-node` | error | An entry in `nodes` that is not a usable node object. |
| `missing-trigger` | warning | Nothing can start the workflow. |
| `unreachable-node` | warning | A node with no path from any trigger. |
| `unbounded-loop` | warning | A cycle with no Loop Over Items node to bound it. |
| `pinned-data` | warning | Pinned data, which is ignored outside manual editor runs. |

### `non-ancestor-reference`, the interesting one

`$('Some Node')` reads that node's output data. n8n can only supply it if the
node already ran on the path leading to the reader. A reference to a node on a
sibling branch, or one further downstream, parses fine, saves fine, and fails at
runtime with `Referenced node is unexecuted`.

The common shape is a "Workflow Configuration" Set node wired into one branch
and referenced from all of them:

```mermaid
graph LR
  Form[Form Trigger] --> Config[Workflow Configuration]
  Config --> Store[Store Submissions]
  Chat[Chat Trigger] --> Agent[Agent]
  Agent -.->|reads $('Workflow Configuration')| Config
  style Agent fill:#fdd,stroke:#c00
```

The Agent is on a different trigger's path, so at runtime the Config node has
not executed and the reference throws.

Two things stop this rule from crying wolf:

- **Sub-nodes see what their parent sees.** A model or tool is the *source* of
  its `ai_*` connection into the node that uses it, even though it executes
  inside that node's run. `ai_*` edges are therefore followed in the opposite
  direction to `main` edges when computing ancestry and reachability.
- **Not every read needs execution.** `.params` and `.isExecuted` come from the
  node's definition, and a Loop Over Items node reading its own `.context` is
  how `noItemsLeft` works. None of these are reported.

## Scope and limits

- **Node types are matched by name, not by registry.** Triggers are recognised
  by a known list plus a `*Trigger` suffix; pass `additionalTriggerTypes` for a
  custom trigger that follows neither.
- **All string parameters are scanned**, not just `=`-prefixed expressions,
  because Code nodes hold plain JavaScript whose `$('X')` calls break on a
  rename just the same. Selector-shaped names (`$('#row')`) are dismissed as
  jQuery only when no node actually bears the name, so a node called
  `.env loader` is still checked; sticky notes are skipped entirely, their
  content being prose.
- **Only literal node names are seen.** A reference built at runtime, such as
  `$(someVariable)`, is invisible to static analysis.
- **`unbounded-loop` is a heuristic**: a cycle counts as bounded when a Loop
  Over Items node sits in it. A loop terminated by an IF branch is still
  reported, because whether it terminates depends on data.

## Development

```bash
pnpm test        # vitest
pnpm typecheck
pnpm build
```
