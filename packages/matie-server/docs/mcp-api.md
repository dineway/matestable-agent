# MCP protocol and access

The SDK implements a stateless JSON-RPC endpoint over HTTP POST. Read
[mcp-tools.json](mcp-tools.json) for actual advertised protocol versions and
input/output schemas; [mcp-tools.md](mcp-tools.md) is its generated tool reference.
The documented version strings describe this implementation, not a claim of
support for every optional feature of those protocol revisions.

## Connect a new independent Playground

The creation Skill runs in the chat. Install these packages only in the deployment.
On a confirmed owner-private Site, enable `agentSetupAllowed` just for the handoff
(the maintained starter uses `MATIE_SETUP_OPEN=agent`). An authenticated request
can then discover `matie_connect_playground` before the first visit. This is the
only available tool until the first owner binds. A shared or public deployment
must leave this setting off. Apply migration `0027_playground_handoff.sql` first.

Build the starter with the selected public preset. Its verified sprite is included in the deployment. Pass the `matie-agent/1` record from the private conversation. A successful call
returns the run ID, name, look, city, number of saved notes and model key status.
Repeat only the same confirmed payload if the reply was interrupted. Changed
input, a different owner and an already initialized world are rejected.
Disable setup after verification. The normal private tools remain available.
A configured key alone does not verify model replies.

## Two different services

| Service | Default mount | Access and purpose |
| --- | --- | --- |
| Personal Matie | `/mcp` | Verified instance owner. Taste, evidence, independent recommendations, personal game and safe connection status. |
| Matestable content | `/api/public/matie/mcp` on the content host | Anonymous read-only published restaurant/city/work evidence. Never send private Taste, credentials or general chat context. |

A personal Site should use its native Sites plugin connection. Site hosting
access and Matie owner authorization are separate; a platform service token
provides no owner identity. Model grants stay in their model runtime. Neither a
maintenance key nor a runner key authorizes the personal MCP endpoint. Another
host must supply a real verified identity adapter and publish its scheme; do
not copy trust in a platform-injected identity header onto a public server.

Owner authorization runs before discovery, listing and calls. A non-owner
cannot discover private tools through this endpoint. Anonymous content access
still checks publication, withdrawal and author visibility on every read.
Its default production address is configured in the content client; deployment
availability must be checked separately from the local handler implementation.

## Wire behavior

Use `Content-Type: application/json`, `Accept: application/json`, and a supported
`MCP-Protocol-Version` when known. Requests are single JSON-RPC 2.0 objects with
a string or number ID. Arrays/batches are not supported. Methods:

- `server/discover`: returns supported versions, tool capability and server info.
- `initialize`: returns the requested supported version, or `2025-11-25` when
  the parameter is unsupported. An unsupported explicit protocol header is 400.
- `notifications/initialized` and `notifications/cancelled`: acknowledged with
  HTTP 202 when sent without an ID. Cancellation notifications are not mapped
  to persisted jobs; abort the active HTTP request and inspect saved state.
- `ping`: returns an empty object.
- `tools/list`: returns the complete current tool inventory, schemas and hints.
- `tools/call`: takes `{name,arguments}` and runs the corresponding domain call.

GET/SSE subscriptions, resources, prompts and session identifiers are not
implemented. Unknown methods return JSON-RPC `-32601`, unknown tools or invalid
arguments `-32602`, invalid requests `-32600`, and malformed JSON `-32700`.
Non-JSON bodies are 415. Unsupported methods are 405. Owner/auth/origin failures
occur at HTTP level before tool execution.

A successful call returns `result.content` with one JSON text block,
`result.structuredContent` with the same data, and `isError:false`. Runtimes
validate against the published output schema before returning structured
content and remove fields outside that projection. Explicitly open metadata
containers retain the extensions allowed by their schema. A result-contract mismatch is a
tool error; a prior mutation may already have committed, so read its current
state before retrying.

A domain failure returns HTTP 200 with `result.isError:true`; its text block
contains `{error,message}`. Do not treat HTTP 200 or a nonempty text block as
success. Unexpected internal exceptions return a generic service error without
infrastructure details. A failed recommendation preserves its saved chat turn;
reopen that conversation for recovery. Tool hints describe behavior and never
grant permission to change or disclose data.

## Limits and retry rules

Personal request bodies are at most 65,536 bytes; content requests are at most
16,384 bytes. Each structured tool result is at most 200,000 encoded bytes; the
JSON-RPC envelope also includes a text copy. Narrow or paginate instead of
silently dropping evidence. Schemas include per-field/array limits; their sum
can still exceed the overall byte limit.

Personal recall supports offset 0–10,000 and limit 1–30; use `nextOffset` until
null. Public searches support limit 1–10, offset 0–5,000 and return `nextOffset`.
Public source revisions/provenance identify retrieved evidence; missing review
sources remain missing. A content outage is not an empty search or a factual
claim that no restaurants match.

A source reference makes deliberate capture idempotent, including after
forgetting. Field changes require their opaque versions. Game departure needs
a stable requestKey and identical input. Model/recommendation retries require
explicit intent and may consume allowance. HTTP interruption does not authorize
starting another model attempt automatically. Read current state after an
uncertain mutation acknowledgement.

The SDK enforces byte/record/lease limits, but does not promise a global
requests-per-minute quota. The deployment owns rate limiting and its 429 policy.
Private responses are no-store. Public content enables cross-origin requests
from HTTPS origins; the personal endpoint rejects cross-origin writes.

## Connecting through Codex or another client

Use the personal Site's native plugin to list tools and read `matie_status`,
then a cabinet, before writing. Call `matie_remember` only for deliberately
shared culinary material with attributable sources. Call `matie_recommend`
with the meal's JTBD goals and explicit constraints; it executes inside Matie
and returns a saved decision rather than using host conversation history.

The public content service does not require a Matestable account. Independent
clients may query it for venue evidence without sharing their private Taste.
A custom client can call either documented protocol without installing the
Matie UI SDK. Actual native plugin publication, owner connection and unattended
schedule access remain separate deployment acceptance checks.
