# DECISIONS.md

One block per real decision. The "reverse if" field is the important one — it
gives a later session permission to overturn a choice instead of treating it as
scripture.

---

### A separate package, not a module inside `n8n-workflow`

**Chosen:** `packages/@n8n/workflow-lint` as its own workspace package.
**Rejected:** `packages/workflow/src/lint/`, which would have avoided all
packaging work and put the code next to the traversal utilities it echoes.
**Why:** `n8n-workflow` is imported by `editor-ui` and ships to the browser.
Rules, messages and a Levenshtein table are dead weight for every user who never
lints. A separate package also keeps the dependency arrow pointing the right way.
**Reverse if:** the linter ever needs to run inside the editor on every keystroke,
where an extra package boundary and its build step would cost more than the bytes.

---

### Local structural types instead of importing `INode` / `IConnections`

**Chosen:** `LintWorkflow` / `LintNode` / `LintConnections`, defined in `types.ts`.
**Rejected:** `import type { INode } from 'n8n-workflow'`.
**Why:** two reasons, and the second is the real one. It keeps the package free
of any dependency, type-only or otherwise, so it builds and runs standalone. But
more importantly `INode` requires `id`, `typeVersion`, `position` and
`parameters`, and a linter's whole job is to accept files that lack them. A real
n8n workflow stays structurally assignable to `LintWorkflow`.
**Reverse if:** the types drift enough that a valid workflow stops being
assignable — then generate `LintWorkflow` from `IWorkflowBase` with everything
made optional, rather than importing it directly.

---

### Scan every string parameter, not just `=`-prefixed expressions

**Chosen:** walk all strings in `parameters`, with a jQuery-selector heuristic
(`$('#row')`, `$('.cell')`) to suppress the obvious false positive.
**Rejected:** only scanning values beginning with `=`.
**Why:** the Code node holds plain JavaScript in `jsCode`, with no `=` prefix,
and its `$('X')` calls break on a rename exactly like expressions do. Restricting
to `=` would miss the single most rename-fragile node type in n8n.
**Reverse if:** the selector heuristic proves insufficient — the next step is
scanning only known code-bearing parameter keys plus `=`-prefixed values, at the
cost of missing community nodes with their own code fields.

---

### Ancestry over all connection types; cycles over `main` only

**Chosen:** `ancestorsOf` follows `main` edges backwards and `ai_*` edges
forwards; `findCycles` uses `main` edges alone.
**Rejected:** one traversal for both.
**Why:** they answer different questions. Ancestry asks "what data can this node
see", which for a sub-node means whatever its parent can see. Cycles ask "can
execution loop", which only `main` connections can cause — `ai_*` edges point
from leaf to consumer and cannot form one.
**Reverse if:** a connection type appears that carries data *and* can loop.

---

### Trigger detection by heuristic

**Chosen:** a known-types set, plus a `/trigger$/i` suffix test, plus an
`additionalTriggerTypes` option.
**Rejected:** loading the real node-type registry.
**Why:** the registry would drag in `nodes-base` and destroy the zero-dependency
property, for a question the type string answers correctly in almost every case.
**Reverse if:** `missing-trigger` or `unreachable-node` starts producing false
positives on community nodes — the escape hatch exists, but if it is needed
routinely the heuristic has failed.

---

### Throw on an unknown rule id

**Chosen:** `lintWorkflow` throws when `options.rules` names a rule that does not
exist. It is the only thing it throws for.
**Rejected:** ignoring unknown ids.
**Why:** the failure mode of silence is the worst kind — you think you disabled a
rule, the typo means you did not, and the finding you meant to suppress keeps
appearing while you look elsewhere. A malformed *workflow* still never throws;
that is input, whereas this is caller config.
**Reverse if:** rule ids ever need to be forward-compatible across versions, e.g.
a shared config file consumed by several linter versions.

---

### One `pinned-data` finding per workflow

**Chosen:** a single finding naming up to five pinned nodes and counting the rest.
**Rejected:** one per pinned node.
**Why:** 1158 findings across 585 corpus workflows made every other rule
invisible. Pinning is a property of the workflow, not of each node.
**Reverse if:** an editor integration wants to mark individual nodes on the
canvas — then `details.nodes` already carries the full list, so the presentation
layer can expand it without changing the rule.

---

### Reference problems classified once, into mutually exclusive rules

**Chosen:** a single `classify()` deciding between `missing` / `self` /
`disabled` / `non-ancestor` / `ok`, with four rules each filtering for one kind.
**Rejected:** four independent checks.
**Why:** one broken expression should produce one finding, not three. A missing
node is also trivially a non-ancestor, and a disabled upstream node would trip
both rules. Each rule still has its own id and severity, so they remain
independently switchable.
**Reverse if:** a case appears where two problems genuinely deserve separate
reporting on the same expression.
