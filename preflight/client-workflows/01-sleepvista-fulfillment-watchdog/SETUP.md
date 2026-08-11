# SleepVista Fulfillment Watchdog — Setup

## What this does

Once a day at 8:00 AM (Edmonton time) it pulls your recent Etsy orders and
your Printful orders, matches them up, and emails you ONLY if something needs
attention:

- an order not shipped more than 48 hours after purchase
- an order that failed or is on hold in Printful
- a paid Etsy order that never showed up in Printful at all

Digital downloads are ignored — Etsy delivers those itself. **No email means
everything is healthy.** A second, tiny workflow emails you if the watchdog
itself ever breaks, so it can never fail silently.

## Files to import (n8n → Workflows → ⋯ → Import from File)

1. `sleepvista-fulfillment-watchdog.json` — the daily check
2. `watchdog-failure-alert.json` — the "watchdog is broken" alarm

## Credentials to create (names must match exactly)

Create these in n8n under **Credentials → Add credential**. The names matter:
the workflows reference them by name.

### 1. `Etsy OAuth2 (PKCE)` — type: **OAuth2 API**

Etsy requires you to have a (free) developer "app" first: go to
https://www.etsy.com/developers/your-apps, create an app, and note its
**Keystring** and **Shared Secret**.

Fill the n8n credential in like this:

| Field | Value |
|---|---|
| Grant Type | PKCE |
| Authorization URL | `https://www.etsy.com/oauth/connect` |
| Access Token URL | `https://api.etsy.com/v3/public/oauth/token` |
| Client ID | your Etsy app **Keystring** |
| Client Secret | your Etsy app **Shared Secret** |
| Scope | `transactions_r` |
| Authentication | Body |

n8n shows an **OAuth Redirect URL** at the top of the credential screen. Copy
it into your Etsy app's **Callback URL** list (in the Etsy developer page for
your app) and save there first. Then click **Connect my account** in n8n and
approve. The button should turn green.

### 2. `Printful API Token` — type: **Bearer Auth**

In Printful: **Settings → Stores → API** (or printful.com/dashboard →
Developers → Tokens). Create a token that can read orders. Paste it into the
credential's **Bearer Token** field.

### 3. `SMTP - Alerts` — type: **SMTP**

This is what sends you the email. For Gmail: host `smtp.gmail.com`, port
`465`, SSL/TLS on, user = your Gmail address, password = an **App Password**
(Google Account → Security → 2-Step Verification → App passwords — a normal
password will not work).

## Values to paste into the workflow

Open the **SleepVista Fulfillment Watchdog** workflow and double-click the
**Config** node. Fill in:

| Field | What to paste |
|---|---|
| `etsy_shop_id` | Your numeric shop ID. Easiest way: open your shop page and use the number Etsy shows in the shop admin URL, or ask me and I'll fetch it from the API for you. |
| `etsy_keystring` | The same Etsy app Keystring as above (Etsy wants it on every request as a header, separate from the login). |
| `printful_store_id` | In Printful, open your store — the number in the address bar (`printful.com/dashboard/store/XXXXX`). |
| `alert_to` / `alert_from` | Already set to your Gmail; change if you want. |

The other numbers (14-day lookback, 48h shipping grace, 2h sync grace) are
sensible defaults — leave them unless you want different thresholds.

Then open the **Watchdog Failure Alert** workflow, double-click **Alert
Config**, and confirm the two email addresses there too.

## Settings to toggle

1. In the watchdog workflow: **⋯ menu → Settings → Error Workflow** → choose
   **Watchdog Failure Alert**. This is the "alarm for the alarm."
2. Select the two nodes' credentials if n8n didn't match them by name: the two
   HTTP nodes and the email nodes each have a credential dropdown — pick the
   ones you created above.
3. Activate **both** workflows (toggle top-right).

## First-run checklist

1. With both workflows still open, click **Execute workflow** on the watchdog
   manually (don't wait for 8 AM).
2. Expected result: either an email titled "SleepVista fulfillment: N order(s)
   need attention", or no email and a green run ending at "All Healthy - Stay
   Silent". Both are success.
3. Check the run in n8n's **Executions** list: the two fetch nodes should each
   show your real orders.
4. Report back: (a) did the run go green, (b) in the "Fetch Printful Orders"
   output, does each order's `external_id` equal the Etsy order number shown
   in "Fetch Etsy Receipts" (`receipt_id`)? That match is the one live-data
   assumption I need confirmed (details below).

## What was tested before delivery

The workflow was imported and executed on a real n8n 2.33.7 instance with
Etsy/Printful swapped for local test doubles serving realistic orders, and a
real SMTP server receiving the mail. Verified: all four failure types get
flagged, healthy runs send nothing, digital orders are excluded, exactly one
email goes out with every problem listed, and the failure-alert workflow
emails when the watchdog dies. What could NOT be tested here: your real Etsy
and Printful accounts — that's what the first-run checklist covers.

## Assumptions I could not verify against live accounts (please confirm on first run)

1. **Order matching.** Printful is expected to store the Etsy order number in
   its `external_id` field for synced orders (with a fallback that also
   matches prefixed/suffixed forms). Step 4 of the checklist confirms this.
   If it doesn't match, tell me what `external_id` looks like and I'll adjust
   the matcher.
2. **Printful statuses.** Printful's docs pages were blocked from the build
   environment; the status list (`draft/pending/failed/canceled/inprocess/
   onhold/partial/fulfilled`) was verified from Printful's official help
   pages and API client libraries instead. Unknown statuses are treated as
   "still in progress" and only flagged once past the 48h grace — so a
   surprise status can never be silently treated as shipped.
3. **Volume cap.** Each run looks at the last 100 orders within 14 days on
   each side. At current SleepVista volume that is far more than enough; if
   you ever exceed ~7 orders/day sustained, tell me and I'll add pagination.
