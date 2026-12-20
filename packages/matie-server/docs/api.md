# Matie public API contracts

These contracts let another application use Matie without the default interface,
or implement a compatible adapter without private package imports. Publicly
documented APIs are not automatically anonymous. The deployment must publish
its concrete origin, owner authentication and supported SDK/API versions.

- [OpenAPI](openapi.json): all current personal HTTP paths, inputs, responses,
  byte limits, access annotations and retained legacy aliases.
- [Taste](taste-api.md): unified inline documents, evidence, conflict handling.
- [Chat and JTBD](chat-api.md): saved turns, streaming, recovery and a runnable
  Fetch-only client in `examples/raw-client.mjs`.
- [Portability](portability-api.md): archives, one-writer handoff and recovery.
- [Local game](game-api.md): local rules, progress, keepsakes and public showcase.
- [Model runner](codex-local.md): separate local plan grant and scoped job access.
- [MCP protocol](mcp-api.md), [tool reference](mcp-tools.md) and
  [machine-readable tools](mcp-tools.json): private owner and anonymous content
  services, schemas, errors and limits.
- [Domain adapters](taste-domain.md): shared field/projection rules for hosts.
- [Custom host and conformance](custom-host.md): an independent host adapter and
  a Fetch-only probe for compatible servers.

## Authentication and versions

The personal HTTP default mount is `/api/personal`, configurable by its host.
Every owner operation requires a verified identity that matches the stored
instance owner. Site visibility, owner access, model authorization, maintenance
keys and runner keys are distinct permissions. A personal Site's platform
service token does not grant an owner identity. Do not implement authentication
by trusting a caller-supplied user ID/header on an ordinary public server.

Send `Matie-API-Version: 1`. An unsupported explicit version returns 426 before
mutations. Omitted versions currently mean 1 for existing consumers. JSON/SSE
responses include the version header and private no-store policy. The
capability endpoint returns feature names without owner/configuration details;
clients should use it before optional game/runner operations.

Package versions, API major, archive version and schema migration identities
are separate. Pin a tested package set; a main-site update does not update a
personal Site. The current candidates remain unpublished. A released support
matrix, deprecation window and real deployed upgrade are required before
claiming supported cross-release operation. Marked legacy aliases remain
implemented; marking them deprecated does not authorize removing them.

## HTTP semantics

`POST /api/personal/settings/model` accepts only `{version, model}`. The verified
owner can repair the local game's model connection while Taste is frozen or
retained read-only. It preserves Character, showcase, Taste revision and custody,
including a prepared transfer's release. Stale settings or a concurrent custody
change return 409 without applying the edit. Model keys remain in host secrets.
The general settings endpoint still requires writable Taste. On a writable
instance, the model-only operation uses the normal settings mutation rules.

GET reads are safe for private Taste, settings and chat. Game reads can initialize
or settle the local world, as documented in the game reference. No private
endpoint is made anonymous by an OpenAPI tag. Browser POSTs with a different
Origin are rejected; the host also owns its session, CSRF and deployment policy.

POST bodies use UTF-8 JSON. Invalid UTF-8 is rejected before domain mutations. JSON media types are case-insensitive and allow parameters; JSONP is not accepted. The general cap is 70,000 bytes, maintenance/run is 1,000,
runner requests are 400,000, and restore is 8,001,000 (the archive version applies its own lower limit). Per-field character limits
still apply. Byte/array/lease bounds are not a global request-rate guarantee;
hosts must supply any rate limiting and document retry timing.

JSON failures return `{error,message}`. HTTP 409 means reconcile current state;
400/422 mean input/domain validation; 401/403 require correct access; 413 means
narrow or split the payload; 429 means respect the provider/host limit. Provider
and network errors do not permit changing models, paying through another route
or automatically retrying an inference. A 200 stream/tool result still needs its
terminal state checked. A write acknowledgement lost in transit can hide a
successful commit: use documented idempotency and read-back behavior.

Output objects can carry additive metadata. Client code should consume documented
fields and tolerate additions. Strict input schemas reject unknown fields where
the runtime uses that schema; other domain handlers may ignore them. Send only
the documented parameters. JSON Schema cannot express every semantic evidence,
revision, custody, URL-origin or exactly-one-primary-goal rule. Runtime domain
validation remains authoritative, and its failure must preserve saved data.

Machine-readable references are generated from exported schemas and served MCP
definitions. Repository checks reject reference drift. The raw-client tests use
an actual HTTP server, split UTF-8 frames, terminal failures, cancellation and
request replay. They verify the contract locally; actual owner authentication,
live model access and deployed Sites behavior still require deployment evidence.
