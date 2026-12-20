# Automatic Taste maintenance

Taste writes are immediate. The Site uses its configured model to consolidate
private culinary connections and to project confirmed judgments into Public Taste after a successful mutation.
Work runs in bounded batches, with progress and leases in the Site's D1. No
Cloudflare Queue, Durable Object or cron binding is assumed. A background
request can end before the whole input is processed; the next authenticated
invocation resumes it. Original judgments and source revisions are retained.

**Taste** shows separate private-organization and Public Taste progress, recovery errors and an explicit retry. Connections remain interpretations with exact current original references; they do not rewrite judgments or waive boundaries. Owners can dismiss an incorrect connection, and archive version 4 preserves that decision. Model
failures preserve private notes and manual wording. Retry after connecting or
repairing a model; do not switch billing routes. Changed/forgotten evidence
withdraws its old projection immediately. Setup frameworks, tentative notes,
private constraints, personal place history, Writing Voice and raw conversations
are not projection inputs.

## Preferred scheduled client: the Site's own plugin

Use `matie_maintenance_status` and `matie_maintain` through the native private
plugin. They require the bound owner identity, including when called from a
scheduled agent. Read the installed Sites recurring-update instructions before
creating or changing an actual schedule. Inspect linked automations first,
preserve paused state and avoid a duplicate schedule.

Verify a fresh unattended caller can use the installed plugin and read back
saved progress before calling unattended maintenance ready. A browser session,
a local fixture or a saved schedule does not prove that access.

A suitable bounded task is: inspect maintenance status; if pending, invoke up
to four steps and inspect the returned status. The one-to-four step budget is shared between both tasks, not multiplied. Inspect the aggregate status and its individual `tasks`; a private failure does not mean Public Taste failed. A pending result retains progress
for the next run. A `needs-attention` result stops automatic retries and reports
the model/configuration problem. Use `retry: true` after an explicit repair or
owner retry, not on every scheduled occurrence. Do not fetch X timelines or
copy the scheduled agent's conversation into Taste.

## Other clients: restricted remote API

The owner can create/revoke a maintenance key under **Connections & models →
Background maintenance → Connect another maintenance client**. Each key permits
only maintenance status and execution. It cannot read Taste, chat, archives,
source text or model credentials, and cannot edit original judgments/settings or create
more keys. Only the hash is stored; the original key is shown once in the owner
UI. Keep it in the client's secure configuration, never source or a schedule
prompt. There are at most five active keys.

| Request | Behavior |
| --- | --- |
| `GET /api/personal/maintenance/status` | Current/pending/running/needs-attention/read-only state, counts and safe error |
| `POST /api/personal/maintenance/run` | JSON `{ "steps": 1, "retry": false }`; accepts one to four bounded steps |

Send the key in `Matie-Maintenance-Key`. A private Site also needs its independent
Sites service-access authorization (`OAI-Sites-Authorization`) when the caller
has no visitor session. Acquire it through supported Sites tools for that same
Site; the maintenance key does not bypass the hosting audience. Do not publish
the Site just to make the updater work. A fresh client must verify both layers.

The API never accepts an owner ID or arbitrary task name. Read the returned
state, not only HTTP success. A completed input is not billed again on replay.
Interrupted workers lose their lease and cannot overwrite a newer result.
Custody handoff revokes old maintenance clients and clears unfinished drafts;
the destination reconnects its own clients. Credentials are excluded from Taste
archives.
