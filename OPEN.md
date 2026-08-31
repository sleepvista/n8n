# OPEN.md

_Overwritten each session. One question, one next action._

## Current question

Are the four `non-ancestor-reference` findings in the AI-workflow-builder
reference fixtures true positives that should be fixed upstream, or is the rule
still missing an exemption?

This matters because those fixtures are the *reference answers* used to evaluate
the AI workflow builder. If they are genuinely broken, the evaluation is scoring
against workflows that would fail at runtime. If instead the rule is wrong, then
`non-ancestor-reference` is not yet trustworthy enough to wire into CI, which is
the whole point of building it.

Current reading: **true positives.** `rag-assistant.json` has three independent
trigger paths, and a `Workflow Configuration` Set node sits on the form-upload
path only, while `Retrieve from Pinecone` (chat path) and `Send Daily Summary
Email` (schedule path) both read `$('Workflow Configuration')`. Neither can see
it at runtime. `invoice-pipeline.json` looks like the same shape. But this is a
reading of the graph, not a confirmed execution, and that gap is the question.

Repro:

```bash
cd packages/@n8n/workflow-lint && pnpm build
node dist/bin.js --no-color \
  ../../@n8n/ai-workflow-builder.ee/evaluations/fixtures/reference-workflows/rag-assistant.json
```

## Next concrete action

Actually run `rag-assistant.json` far enough to observe the failure rather than
infer it — the cheapest route is a focused test that drives the expression
resolver over that fixture and asserts what `$('Workflow Configuration')`
resolves to from `Send Daily Summary Email`. `packages/workflow/test/fixtures/
WorkflowDataProxy/errors_workflow.json` is the model: it is n8n's own fixture for
this exact runtime error, with nodes named "Reference impossible with .item" and
"NoPathBack", and the linter already flags all three of its cases.

If confirmed, the follow-up is to fix the fixtures (wire the config node into
each path, or inline the config), not to weaken the rule.

## Deliberately not started

Wiring the linter into CI or the editor UI. That decision waits on the answer
above — a rule that cries wolf must not become a merge gate.
