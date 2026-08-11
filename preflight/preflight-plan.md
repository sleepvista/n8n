# Preflight: Validation Plan, MVP Architecture, and Pricing

Working name: Preflight. A pre-deploy check for n8n workflows, aimed at agencies running client instances. Sequence agreed: validate demand first, then build, then price.

## Part 1: Demand validation (do this before writing code)

Goal: 25 waitlist emails and at least 5 real conversations with agency operators inside 3 weeks. If you cannot get that, the wedge is wrong and you saved yourself months.

Steps:
1. Wire the landing page form. Create a free Formspark or Tally form, paste the endpoint into the two spots marked SWAP THIS in index.html, deploy to Netlify or Railway on a cheap domain (getpreflight.app or similar, check availability).
2. Post in the n8n community forum (draft below). The forum allows tool discussion, and monitoring tools have been shared there before without backlash. Do not link the landing page in the first post. Ask the question, share the link only when someone asks or in a follow-up.
3. Post in r/n8n and r/automation a few days later (draft below).
4. DM 10 agency operators who commented on the "agency pricing plan" forum thread and the "manage multiple client automations" threads. Offer a 20 minute call. These people already described the pain in public.
5. Track one number: how many people say they would pay, and what number they say when you ask "what would this be worth per month."

### Forum post draft (n8n community, category: Questions or Built with n8n)

Title: How do you test workflow changes before pushing them to a client instance?

Body:

I run automations for clients across several self-hosted instances and I keep hitting the same wall. I edit a workflow, it looks fine in the editor, and days later something downstream turns out to have been broken the whole time. Nothing failed, so nothing alerted.

Right now my "process" is clicking Test Workflow with pinned data and hoping. Version control and environments exist on the Business plan but that is not realistic to buy per client.

Curious what others managing multiple client instances actually do. Do you keep a staging copy of every workflow? Export JSON to git by hand? Just accept the risk?

I have been sketching a tool that records real executions and replays them against an edited workflow before deploy, with a diff of what changed. Before I build more of it I want to know if this is a me problem or a everyone problem.

### Reddit post draft (r/n8n)

Title: Agencies: what happens between "I edited the workflow" and "I pushed it to the client's instance"?

Body:

Honest question for people running n8n for clients. n8n has no test suite, no way to say "these 30 real executions should still produce the same outputs after my edit." Versioning and environments are locked to the 600+ euro Business plan.

So what do you actually do? Duplicate the workflow and test on the copy? Separate staging instance per client? Nothing, and eat the occasional 2am incident?

I am building a small tool for myself that snapshots workflow versions, records executions as replayable test cases, and diffs outputs before deploy. Trying to figure out if anyone else wants this before I go further. Not linking anything, just want to hear how you handle it.

## Part 2: MVP architecture (build only after validation)

Principle: Preflight never touches n8n source code. It talks only to the public REST API and webhook endpoints of registered instances. This keeps it clean of the Sustainable Use License, which restricts reuse of n8n code, not tools that integrate with it.

### What carries over from flightbox

flightbox already has the hard primitives: record a pipeline run into a cassette, replay it deterministically with external calls stubbed, diff two runs with drift attribution, render an HTML diff report, and redact PII into an encrypted vault. Preflight is those primitives with a different recorder and a multi-tenant shell around them.

New work is mostly: the n8n API adapter (recorder and deployer), the sandbox executor, and the SaaS shell (auth, orgs, billing, dashboard). The diff engine, cassette format, redaction, and report rendering should be lifted from flightbox and generalized from "LLM calls" to "workflow node executions."

### Components

1. Instance connector
   - Agency registers an instance with base URL plus n8n API key. Health check on registration.
   - Poller pulls workflow definitions on a schedule and on demand. Every changed definition becomes a new immutable version row (content hash dedupes). This gives version history and rollback with zero n8n-side setup.
   - Execution collector pulls execution data (status, per-node input and output, timing) via the executions API. Selected executions get promoted to fixtures (cassettes).

2. Cassette store
   - flightbox cassette format extended: one cassette per execution, entries per node with input items, output items, and any external HTTP request and response captured from execution data.
   - PII redaction pass on ingest, using the flightbox scrub pipeline. Placeholders in cassettes, raw values in the encrypted vault, per agency key.

3. Replay sandbox
   - A dedicated internal n8n instance (or per-org container) owned by Preflight, never the client's.
   - To replay: import the edited workflow JSON, rewrite external-call nodes to hit a local stub server that serves the recorded responses from the cassette, inject the recorded trigger input, execute, capture per-node outputs.
   - Nodes with no recorded response (new nodes calling new endpoints) are flagged as untestable in the report rather than silently passed. That honesty is a feature.

4. Diff engine (from flightbox)
   - Structural diff of per-node outputs between the live version replay and the edited version replay.
   - Noise controls: ignore rules for timestamps, ids, and fields the user marks volatile. Approved diffs become the new expected baseline (the flightbox accept flow).

5. Deploy gate
   - Deploy pushes the edited workflow JSON to the client instance via the API and pins the prior version for one-click rollback.
   - Gate policy per instance: block on any unapproved diff, warn only, or off.
   - Audit log row per deploy: user, timestamp, version pair, test summary.

6. Dashboard
   - Instances list with health, workflows with version timelines, diff review screen (the flightbox HTML report embedded), deploy history.

### Stack

- Backend: Python (FastAPI), reusing flightbox as a library. Postgres for versions, cassette metadata, orgs, audit. Object storage (S3 compatible) for cassette bodies.
- Worker queue for polling, replay jobs, and diff jobs (RQ or Celery, keep it boring).
- Frontend: React, single app. Host on Railway (you already run ListEZ there) with Supabase or plain Postgres.
- Sandbox: n8n Community edition containers, one per org at first, spun up on demand. Running n8n internally to execute customer workflows for testing is internal tooling, but confirm the SUL boundary with a lawyer before launch since Preflight is a commercial service that runs n8n containers as part of delivery. This is the one real legal question in the plan. A fallback exists if needed: a minimal node interpreter for the top 30 node types, which is more work but removes the dependency.

### Known hard problems (plan for these, do not discover them)

- Replay fidelity: n8n execution data can truncate large payloads and does not capture every external response for every node type. Recording completeness must be measured and shown per fixture, never assumed.
- Credentials never leave the client instance. The sandbox uses stubs only. Any node that cannot be stubbed is marked untestable.
- Version skew: client instances run different n8n versions. Pin sandbox containers to match the source instance's major version.
- Cloud instances have API access only on paid plans; the first market is self-hosted agencies, which is fine because that is where the pain is.

### MVP cut for first paying user

Versions plus rollback plus manual replay-and-diff on one workflow. No gate policies, no teams, no billing automation. That alone beats what €667 a month buys, and it is roughly the flightbox pipeline behind an instance connector.

## Part 3: Pricing

Anchors from research: n8n Business at about €667 per month is the only official way to get versioning and environments. Agencies currently pay $3 to $50 per month per client for hosting. Free open-source tools (n8n-sentinel) own monitoring, so monitoring cannot be the paid feature.

Draft tiers (also on the landing page):
- Solo, $29 per month: 3 instances, versioning, rollback, record and replay.
- Agency, $79 per month: 15 instances, deploy gates, approvals, audit trail. This is the tier the product is designed around.
- Scale, $199 per month: unlimited instances, seats and roles, priority support.

Rationale: price per agency, not per instance, because per-instance pricing is exactly what agencies resent about n8n Cloud. $79 is under one hour of agency billable time and roughly one tenth of the Business plan. Founding users get lifetime lock on these rates, which costs little and rewards the validation cohort. Revisit after 10 paying customers; the likely error is pricing too low, not too high.

## Part 4: Competitive landscape (researched Aug 10, 2026)

No company sells the exact product. The field:

- n8n itself is the real competitive threat. Their enterprise tier now advertises "evaluations" (test workflows with real data before deploying, aimed at scoring AI agent quality) and "workflow diffs" (side-by-side comparison of staging vs production definitions). Both are license-gated; self-hosted Community users report the evaluations tab does not even appear. Key distinction to preserve in positioning: n8n diffs workflow definitions, Preflight diffs replayed outputs, meaning behavior. Their gating strategy keeps Community-edition agencies unserved, which is the market. Risk is trajectory, not current state, so validation and build speed matter.
- DIY templates: n8n's own template library carries a community-built GitHub-based deploy workflow pitched at agencies and MSPs. Free, assemble-yourself, versions definitions only. Evidence of demand, not competition.
- Consultancies (Wednesday Solutions, LumaDock, Groove Technology) publish Git plus CI/CD patterns and sell setup services. Scripts, not products, and unmaintained in practice.
- Monitoring: n8n-sentinel and FlowPulse, both free. Confirms monitoring cannot be the paid feature.

Nobody productizes: record real executions, replay against an edit with external calls stubbed, diff outputs node by node, gate the deploy, across multiple client instances.

## Part 5: Forum-driven requirements

The n8n community forum documents recurring failure classes. Each is either a technical risk Preflight must engineer around or a feature the market is asking for in public. These are requirements, not suggestions.

1. Missing execution data. Users report execution details absent from the UI on large-payload workflows (suspected memory limits) and "execution was interrupted, data was not saved" errors. Preflight consumes this exact data as fixtures, so: every fixture carries a completeness score, incomplete nodes are marked untestable, and a test never reports PASS on partially captured data. Honest degradation is a core product principle.

2. Upgrade breakage. Documented case: workflows fine on v1.x, then Crashed with no error details and auto-deactivation after upgrading to v2.1.4. Feature response, roadmap after MVP: upgrade check. Spin the sandbox on the target n8n version, replay the client's fixtures, report "safe to upgrade" or list the workflows that break, before the client's server is touched. No one offers this and every n8n release generates demand threads.

3. Breakage that is not the user's edit. Consultancy consensus: most n8n bugs are expired OAuth tokens, third-party APIs changing their JSON, nodes deprecated after updates, or blocked webhooks. Requirement: the diff engine must do drift attribution (reuse from flightbox), distinguishing "your edit changed this output" from "the external API now returns a different shape than the recording."

4. Silent stops. Triggers stop firing with no executions and no errors, discovered days later by clients. Requirement, near-free since Preflight already polls executions: cadence heartbeat per workflow ("normally runs 40 times a day, zero since Tuesday"). Catches the failure class testing cannot.

5. Sub-workflow complexity. Intermittent failures where sub-workflow execution starts at the wrong node and expressions reference unexecuted nodes. MVP scope: detect Execute Workflow nodes, replay the parent with the sub-workflow's recorded output stubbed, flag full-chain replay as explicitly unsupported until a later phase. Never pretend coverage.

Marketing note: each failure class above maps to living forum threads. Content strategy writes itself: one article per failure class, answering the thread's question genuinely, with Preflight as the productized fix.
