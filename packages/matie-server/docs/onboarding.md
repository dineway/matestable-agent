# Playground deployment and private clients

The maintained `matie-create` Skill is the entry point for creation, account
verification and deployment choices. Matestable exposes it at
`/skills/matie-create/SKILL.md`; its anonymous hanging-pet status page is
`/matie/onboard/`. The main-site contract lives at
`/api/matie/agent/openapi.json`. These are public instructions, not private access.

## New Matie

Run Matie Create and Matie Taste inside the owner's conversation. The Agent
can call the verified account API directly. A new official registration uses
`POST onboard/pets` with an approved preset, the previously reviewed active
pet ID (or null) and optional First Taste. Existing accounts reuse Taste.
The progress page never asks for creation choices or writes a profile.

An independent [Site deployment](mcp-api.md#connect-a-new-independent-playground)
uses this SDK to consume the confirmed profile. A private Site needs its
own authenticated owner. Match the name, preset and city on readback. First
meal advice can stay in the original chat without a Site model.

## Existing SQLite preparations and signed transfers

These commands are for maintaining an existing installation. A new chat
does not need the CLI or a local database.

`LocalMatiePreparation.open(directory, {city,character})` creates a locked private
workspace with persisted SQLite Taste and owned media. Reopening does not reset
its identity or evidence. `choose`, `progress`, `status`, `request` and the signed
`transfer` helper operate on that actual preparation. `connect` initiates the
chosen email/X owner confirmation; `accountStatus`, `remote`, `attachRuntime`,
`runtime` and `finish` reconcile real account/runtime results. Always `await
close()` to release the SQLite handle and workspace lock. The Node-only export
must not be imported into browser/Worker bundles.

The `matie-onboard` CLI is a thin caller of these exports. Run `--help` for named
options. Save private inputs/results outside source control. Account and runtime
credentials are separate 0600 files. Collect setup choices in the Agent host.
`quick-setup` saves the guided answers and begins the selected verification.
`complete-hosted` resumes after verification and activates the signed handoff
for official Playground with hosted Taste. The owner can then open their
authenticated Playground and run an example chat later.

Share the read-only progress URL. Start `matie-onboard live` if the host can keep
the process running. The browser updates its URL fragment and local record
keyed by Matie ID. The relay stores no history. The Agent resends current state
when someone reconnects. Progress contains safe metadata and grants no account
authority. The separately installed `matie-taste` skill reads the active runtime
with `taste-context` and keeps public place searches separate from private Taste.

A host-authenticated owner creates a private client key through
`POST connections/keys` with a label, `taste` or `owner` scope and 1–90 day
lifetime (default 30). Only a SHA256 digest is stored. List/revoke through the
same owner's session, not through another client key. Send it in
`Matie-Client-Key`. Existing hosting authentication remains separate. A
Taste-only connection cannot read chat or operate the game. Owner non-Taste
writes need `Matie-Owner-Request` UUID, in addition to domain request IDs and
versions. Provider/model credentials never serve as Matie access credentials.

`GET onboarding/status` reports persisted identity, current custody and the
latest signed inbound import. `modelVerified` means a saved completed reply from
the selected model after import; merely having an API key is insufficient. A
runtime with its own storage and server-side `AI_GATEWAY_BASE_URL` /
`AI_GATEWAY_API_KEY` can continue after the setup Agent exits. A selected local
model runner has its own availability contract.

Prepare/restore/release/activate preserves one writable Taste store. Keep receipt,
source signature, digest, version and exact destination together. Retries reuse
saved identities; conflicting/nonempty destinations fail without overwriting.
Onboarding never transfers official game accounting or merges chat histories.
Official numbers remain central and immutable; standalone runtimes have none.
Every trip, spend and public action still requires an explicit owner instruction.


## Standing travel

An owner can use `GET /api/personal/travel/schedule` to inspect and
`POST /api/personal/travel/schedule` to save their instruction. For example,
`{"enabled":true,"game":"personal","days":["Fri"],"hour":18,"minute":0,"timeZone":"Australia/Melbourne","maxCoins":20}`.
Set `enabled` to false to pause. The self-hosted Astro Worker invokes the same
scheduler from its minute trigger. A missed minute is skipped. The scheduler
derives one request key per local day and applies the cap to food plus pocket
money. For `game: "official"`, set the owner's active Matestable Agent key as the
Site secret `MATIE_OFFICIAL_AGENT_KEY`. This key stays on the server. The Site
calls official travel endpoints and records its last result. Matestable handles
official debits and journeys. The host must support a scheduled Worker trigger.
An expired or revoked official key blocks subsequent departures until renewed.
