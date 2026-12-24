# Automatic Taste maintenance

Taste writes are immediate. The Site uses its configured model to consolidate
private culinary connections and to project confirmed judgments into Public Taste after a successful mutation.
Work runs in bounded batches, with progress and leases in the Site's D1. No
Cloudflare Queue, Durable Object or cron binding is assumed. A background
request can end before the whole input is processed; the next authenticated
invocation resumes it. Original judgments and source revisions are retained.

Keep normal maintenance in the background. Confirm the requested save or edit
without asking the owner to monitor the job. Interrupt only for a concrete
action, such as reconnecting the selected model, starting a paired computer or
shortening an oversized field. Link directly to that setting when possible.
Temporary provider errors, malformed suggestions and internal job counts stay
out of ordinary replies. Report diagnostics if the owner explicitly asks.

The owner can expand **Taste insights** to inspect original notes or dismiss
an interpretation. This preserves the notes and their boundaries. A changed or
forgotten source withdraws its old projection. Setup frameworks, tentative
notes, private constraints, personal place history, Writing Voice and raw
conversations stay outside the public projection.

## Preferred scheduled client: the Site's own plugin

Use `matie_maintenance_status` and `matie_maintain` through the native private
plugin. They require the bound owner identity, including when called from a
scheduled agent. Read the installed Sites recurring-update instructions before
creating or changing an actual schedule. Inspect linked automations first,
preserve paused state and avoid a duplicate schedule.

Verify a fresh unattended caller can use the installed plugin and read back
saved progress before calling unattended maintenance ready. A browser session,
a local fixture or a saved schedule does not prove that access.

Inspect each task in the returned status. Run at most four steps across pending
tasks and leave further batches for a later invocation. A connection repair or
a changed input can resume eligible work. Reserve `retry: true` for a verified
repair or an explicit owner request. Keep the chosen model and billing route.
Do not fetch X timelines or copy the scheduled agent's conversation into Taste.

## Other clients: restricted remote API

The owner can create/revoke a maintenance key under **Connections & models →
Access → Maintenance → New maintenance key**. Each key permits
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
