# Handoff: Build 3 n8n Workflows for Logan

## Who you are working with

Logan is not a coder. He imports what you produce and pastes credentials where you tell him. Your obligations: explain decisions in plain language, never do quick fixes or patches (find the real issue, implement the sustainable fix), and double check everything before presenting it. "It should work" is not a state; prove it ran.

## Context

Logan runs three ventures these workflows serve:
1. SleepVista Art: Etsy print-on-demand shop (93+ listings). Digital downloads plus physical prints fulfilled by Printful.
2. Calgary property tax appeal service: Python analysis engine scores properties from Calgary open data (strong_case / worth_reviewing / etc.). Product: free checker, then $79 Evidence Packet, $149 Packet Plus. Stripe is already configured (used by his ListEZ SaaS).
3. ListEZ: his Etsy-automation SaaS on Railway (Flask + Supabase + Stripe).

He is also building Preflight, a testing tool for n8n workflows. These three workflows double as its real-world test fixtures, so build them cleanly: proper error handling, no dead nodes, sensible naming.

## Deliverables

Three importable n8n workflow JSON files, each with a plain-language SETUP.md covering: credentials to create in the n8n UI (names must match the workflow's credential references), settings to toggle, and a first-run checklist. Never embed secrets in the JSON.

Build in this order:

### Workflow 1: SleepVista fulfillment watchdog (build first, self-contained)
- Schedule trigger, daily.
- Pull open/recent orders from the Etsy API (Logan's shop).
- Pull order statuses from the Printful API.
- Match Etsy orders to Printful orders; flag: unshipped beyond 48 hours, failed, on hold, or present in Etsy but missing in Printful entirely.
- Digital-download orders are auto-fulfilled by Etsy; exclude them from physical matching.
- Send ONE email only when at least one flag exists. Silence means healthy.
- Error handling: if either API call fails, email that the watchdog itself failed. A dead watchdog that stays quiet is the worst outcome.

### Workflow 2: Tax appeal funnel
- Webhook trigger receives an address submission from the free checker.
- HTTP call to Logan's analysis engine (he will supply the endpoint; if it is not yet an API, stub the call and tell him what the engine needs to expose, do not build a workaround).
- Email the homeowner their result. If strong_case or worth_reviewing, include a Stripe Payment Link for the $79 Evidence Packet.
- Second webhook receives the Stripe checkout.session.completed event, verifies it, triggers packet generation (stub if the endpoint does not exist yet), delivers to the customer, and appends the sale to a log (Google Sheet or Supabase table, ask Logan which).
- Split this into two workflows if cleaner: intake and post-payment.

### Workflow 3: Cross-venture morning digest
- Schedule trigger, 7:00 AM America/Edmonton.
- Gather: yesterday's SleepVista Etsy orders and revenue; ListEZ new signups and any failed Stripe payments; Railway service health/deploy status; any open flags from Workflow 1 (read its last result rather than re-querying, or call it as a sub-workflow).
- Compose one plain, scannable email. Sections with nothing to report say so in one line.
- Partial failure handling: if one source fails, the digest still sends with that section marked unavailable, and the error is named.

## Testing requirements

- Run a local n8n Community instance in Docker. Import each workflow there and execute it with test credentials or stubbed HTTP responses before delivery. An import error reaching Logan is a failed delivery.
- Use current n8n node versions; do not use deprecated nodes.
- Timezone: all schedules in America/Edmonton.
- Where real API behavior is unknown (Etsy response shapes, Printful statuses), verify against live docs rather than assuming from memory, and note any assumption you could not verify in the SETUP.md.

## What Logan will do

Create API credentials in his n8n instance (Etsy, Printful, Stripe, SMTP/email), paste them into the credential slots you name, activate the workflows, and report first-run results back to you. Design everything so that is ALL he has to do.
