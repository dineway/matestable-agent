# Pet and Agent API

Discover the concrete host's capabilities first. HTTP responses use
`Matie-API-Version: 1`; unknown operations fail instead of silently downgrading.
Personal HTTP/OpenAPI and MCP schemas ship in the installed server SDK's `docs/`
(`openapi.json`, `mcp-tools.json`, `mcp-api.md`). Matestable additionally serves
`/api/matie/agent/capabilities` and `/api/matie/agent/openapi.json` publicly.
Public documentation does not make private data anonymous.

## Authorization and custody

- Matestable: verified Agent connection key in `Authorization: Bearer <key>`.
  Private key remains in local `account-connection.json`, never URL/query/string.
  It expires in 30 days. Read `connections` or POST `revoke` to end that grant.
- Personal runtime: normal host owner session, or a scoped `Matie-Client-Key`.
  Create/list/revoke keys through the signed-in owner's **Agent connections**.
  Taste scope reads and edits culinary memory but not chats, trip actions or
  setup. Owner scope supports those operations. Expiry is 1–90 days; revoked and
  wrong-owner connections fail. Host private access may be required separately.
- Every Matestable Agent write and non-Taste personal client write carries
  `Matie-Owner-Request: <uuid>` tied to the explicit owner instruction. Reuse it
  on retries. It is an attribution requirement, not blanket idempotency: use
  each domain's request key/version, inspect status after uncertainty.
- Independent custody: use the saved personal runtime directly for private Taste reads, writes and chat. Main
  aliases return `MATIE_INDEPENDENT_RUNTIME_REQUIRED` with its safe URL, never
  pretend the main site's empty/read-only store is the active memory.
- Provider keys never authorize private APIs. No endpoint returns their values.

## Ongoing operations

Paths below are relative to `/api/personal` or `/api/matie/agent`. Personal
payloads and results use the published SDK OpenAPI. Official aliases preserve
the existing owner API payloads and errors; they do not copy the personal game.

| Purpose | Personal runtime | Official Agent gateway |
| --- | --- | --- |
| Capabilities and connection status | `GET capabilities`, `GET status` | public `GET capabilities`; verified `GET identity`, `GET profile` |
| Identity/personality | `GET/POST settings` (versioned), `POST settings/model` | `GET/POST matie/settings` (versioned) |
| Avatar library and pet | `GET avatars`, `GET/POST avatar`, multipart `POST avatar-upload`, `POST avatar/create`, `POST avatar/cancel`, `GET pet` | `GET matie/avatars`, multipart `POST avatar/upload`, `POST matie/character`, `POST matie/character/stop` |
| Taste and documents | `GET state`, `GET taste`, `GET taste/document?cabinet=...` | `GET matie/memories`, `GET matie/taste`, `GET matie/taste/document?cabinet=...` |
| Remember/correct/forget | `POST taste/remember`, `POST taste/edit`, versioned field/cabinet mutations | `POST matie/memories`, `POST matie/sources`, versioned `matie/taste/field` and cabinet mutations |
| Private chat | `POST chat` with stable chat/request UUIDs, stream result; `GET chat?id=...`, `POST chat/stop`; search/originals/context APIs | `POST matie/tasks` with `{kind:"memory",requestKey:"...",title:"..."}`, `POST matie/tasks/<id>/messages` with current task version and request key; `GET matie/tasks/<id>` and `/events` |
| Meal reasoning | `GET meal/cities`, `POST meal`, saved chat result | existing owner conversation/restaurant task APIs; no public submission without request |
| State before travel | `GET travel/state`, explicit `POST travel/open` for personal daily supplies | `GET travel/state` |
| Start trip | `POST travel/start`, using advertised food/budget/items, stable requestId | `POST travel/start`, using official game-departure schema and stable requestId |
| Scheduled departure | `GET/POST travel/schedule`, owner-authorized | self-hosted scheduler calls the official `travel/start` endpoint |
| Journey and route | `GET travel/trips/<uuid>`, `/diary`; route in saved trip result | same relative `travel/trips/<uuid>` and `/diary` |
| Photos, diaries, postcards, collection | `GET travel/rewards?kind=...&cursor=...`, reward media/retry | `GET travel/rewards?kind=...&cursor=...`, `travel/rewards/<id>/image`, explicit POST retry |
| Maintenance | owner MCP `matie_maintain`, `maintenance/status`, owner-authorized scheduling | `matie/maintenance/status`, explicit `matie/maintenance/run` |
| Transfer and recovery | `transfer/status`, destination/prepare/resume/restore/release/activate/cancel | hosted source `matie/transfer/...` |
| Connected frontend | separate official `PlaygroundClient` | `GET playground/connection`, `POST playground/challenge`, `POST playground/connection`, grant/code; existing proof protocol |

Read results before subsequent mutations; version mismatches require re-reading
rather than force-overwriting. Trip/request replay uses saved rules and receipts.
Missing, failed and empty public content are distinct. Never send private Taste
or host credentials to the anonymous public content MCP at
`https://matestable.com/api/public/matie/mcp`.

Real pet operations require the intended owner's request. Onboarding does not
start a trip, spend coins, publish a work, enable public participation or turn on
a showcase. Read/reconcile only already accepted work after reconnecting. Fictional
travel rewards are not evidence of human visits. Keep official and personal
accounting separate.

## Scheduled travel

Read `travel/schedule` and get the owner's explicit approval before saving.
For example, use `{"enabled":true,"game":"personal","timeZone":"Asia/Singapore","days":["Fri"],"hour":19,"minute":0,"maxCoins":20}`
for a Friday 7 pm departure using personal coins. The limit includes food and
pocket money. Use `game: "official"` only after setting the authorized official
Agent key in the Site's `MATIE_OFFICIAL_AGENT_KEY` secret. Matestable records
official trips and charges its balance. The Site runs the schedule and skips
missed departures. Save the current settings with `enabled: false` to pause.

## Errors and recovery

`401/403`: reconnect the same intended owner, renew/revoke a connection as needed;
do not substitute provider keys or another account. `409`: inspect current
version/custody/import state. `413/415`: use the documented asset/body limits.
`426`: upgrade the incompatible receiver with preserved data. `429/503`: preserve
IDs and read saved work before retrying; no paid/model fallback. `3xx` from a
private host is an access prerequisite, never permission to forward credentials
across origins. Verification, browser progress and data import remain separate.

On Mate’s Table, the owner confirms a new look or activates a saved Matie in **Settings → My Matie**. Uploading artwork adds it to the available looks. Each new Matie starts its own journeys and shares the owner’s Taste Memory.
