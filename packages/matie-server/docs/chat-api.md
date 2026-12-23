# Chat and independent meal decisions

The default mount is `/api/personal`. All operations in this reference require
the host's verified owner session. A Sites service-access token, maintenance key
or model-runner key does not grant private chat access. Requests use
`Matie-API-Version: 1`; JSON and SSE responses identify that same version.

## Independent Playground controls

The signed-in owner can list models with `POST /settings/models` using only
`baseUrl`. The host checks the address against the private key binding before
contacting the provider. A manual model ID also works if discovery is unavailable.
After saving, `POST /settings/test` accepts only the saved settings `version`.
It sends a short request without Taste, attachments or conversation history.
It may use provider credits or plan allowance and never runs on page load.

Use `POST /chat/preferences` with the current chat ID and preference revision
to rename, pin, unpin, archive or restore a conversation. Archived chats stay
readable. Restore one before sending another message.

Stage each file as the `file` part of a multipart request to `/chat/attachments`.
Include the returned IDs in `attachmentIds` on the next message. The limit is
three files of up to 3 MiB each. Supported formats are JPEG, PNG, WebP and PDF.
The host needs private storage. The selected model must support the file type.
Removing a draft attachment calls `/chat/attachments/discard`. A pending queue
entry retains its files. A reply can be retried without uploading them again.

Use `/chat/targets` for private Taste names and the saved city. For public
restaurant results send the city and search terms to `/chat/venues`. The picker
rounds device coordinates to three decimal places on an explicit nearby search.
Only selected `venueIds` go in the chat request. The server checks up to six
published records and attaches their links to the saved question.

Use GET /chat/saved-venues for the independent owner's saved list. POST an
ID, name, city and saved=true to add a bookmark, or an ID and saved=false
to remove it. This list is private and does not change Taste. A backup or
transfer includes it when the owner includes conversations. Sharing a place
uses its public restaurant link and leaves the conversation private.

## Save, stream and return

`POST /chat` accepts `chatId` and `requestId` UUIDs, `text` (1–8,000 trimmed
characters), optional `retry` (default false), and optional `meal`. Save these IDs
before sending. `chatId` identifies the conversation; `requestId` identifies one
turn and its idempotency boundary. Do not reuse a request ID with changed text,
a different conversation or different meal input.

The server saves the prompt before invoking a model. It returns
`Content-Type: text/event-stream`, private/no-store caching and no proxy
buffering. Each event is JSON in an SSE `data:` frame, terminated by a blank
line. Decode UTF-8 incrementally; neither network chunks nor lines correspond
to tokens. No event IDs or Last-Event-ID replay are implemented.

| Event | Meaning |
| --- | --- |
| `saved` with `turn` | The prompt exists. The turn can already be completed, failed or interrupted when replaying a request. Render its saved reply if present. |
| `text` with `text` | Append this delta to the current reply. Partial text is not proof of completion. |
| `progress` with `text` | Status during earlier-context preparation or a meal comparison; do not append it to the final answer. |
| `done` with `turn` | Terminal saved state. Success requires `turn.status === "completed"`; failed/interrupted turns include recovery information. Use the authoritative full `turn.reply`. |
| `error` with `message` | The operation could not reliably persist its terminal state. Read the conversation before deciding to retry. |

The exact event/turn schemas are exported from `matie-contracts/chat` and
included in OpenAPI. HTTP 200 only establishes a stream, not a successful model
request. EOF without a terminal frame is interruption. A valid `done` may
contain a failed turn even after text was received.

`GET /chat?offset=0` returns up to 30 conversations, ordered by update time.
Offsets range from 0 to 10,000. `GET /chat?id=<chatId>` returns that conversation
and its latest 30 turns in chronological order. Use its non-null `before` value
as an exclusive sequence cursor to retrieve earlier turns. A null cursor means
there are no earlier turns. There is no separate cursor for newer text: reopen
the conversation to see its current saved state.

## Conversation-driven Taste

Current memory context uses [local Taste recall](recall.md), with complete
statements, source/version references and UTF-8 limits. Specific conversation
topics do not automatically receive unrelated recent memories. Meal decisions
also request balanced profile coverage; all confirmed boundaries remain mandatory.
No new search-service credentials or extra inference call are required.

For dining advice, Matie applies relevant judgments and their exceptions to
the current meal. The functional, emotional, social, situational and experiential
dimensions help decide which trade-off matters. The reply leads with a choice
and a practical reason. Without a matching record Matie can suggest a pairing
from general knowledge. A suggestion cannot establish a venue fact, the human
author's opinion, or a new memory.

Ordinary private chat can record a new culinary statement, keep an interpretation
tentative, replace a judgment the current owner message explicitly corrects, or
forget an explicitly targeted current judgment. Meal requests do not run these
actions. Old conversation text, assistant replies, fictional travel and quoted
third-party experience are not new owner evidence. Unrelated biography and
temporary meal requirements are excluded by the extraction policy.

The selected model returns one structured response, with `reply` first,
`memories` and `forget`. This uses the same model call as the reply, including
the local subscription runner; it does not start a second extraction request.
The public model response schemas are in `matie-contracts/conversation-taste`.
Custom model adapters must return that JSON when the request instructions ask
for it. Streaming JSON is decoded by `matie-server/model/json-reply`; only its
reply text reaches the client, not raw memory actions.

Every proposed memory needs an exact quote from the current owner message.
Confirmed text must be a verbatim part of that quote. Interpreted text remains
tentative; it cannot replace a confirmed judgment. Target IDs and versions must
come from the supplied current memory context, and fields/cabinets must already
exist. The SDK's shared grounding rules also serve hosted conversations.
These checks prove provenance and scope, not infallible model interpretation;
owners can inspect and correct the result in Taste.

The personal runtime commits all validated memory changes and the completed
reply in one atomic database batch, guarded by ownership, writable custody,
current Taste revision and the active reply attempt. Invalid actions, an
interrupted stream, a concurrent change or rejected database batch leave those actions
unapplied. Failure retains the prompt and available reply text. Replaying a
completed request never repeats inference or memory writes; explicit retry of
a failed request may try again. The original Taste baseline is retained across
retries. If Taste has changed since the message was first sent, an old retry
cannot apply memory actions (`MATIE_CHAT_MEMORY_STALE`); send a new message to
deliberately change the current memory. Repeated retries do not clear this guard.

A storage failure reports `MATIE_CHAT_SAVE_FAILED`, not a model-connection error.
Read the conversation before retrying: loss of a commit acknowledgement does not
prove the write failed. If a completed reply was committed, it remains completed
and reusing its request ID returns the same receipt without another model call
or memory mutation. If terminal state cannot be confirmed, the stream emits an
`error` instructing the client to reload rather than claiming success or rollback.

When a commit changes Taste, `turn.taste` contains actual counts:
`{saved,tentative,replaced,forgotten}`. The same receipt survives reload through
`GET /chat`. Its absence means this turn did not commit a Taste change; a saved
conversation alone does not imply a saved preference. The standard interface
shows the counts and links to the existing unified Taste entry. Source evidence
stores only the selected supporting passages under `chat:<requestId>`, while
the full message remains private chat history. Corrections and forgetting retain
revision/tombstone history and immediately invalidate old public projections.
Corrections and forgetting exclude earlier conversation context. Ordinary
additions preserve compatible context as described below.

Hosts with a background-execution adapter schedule the existing bounded Public
Taste maintenance after committing. Maintenance failure cannot undo the saved
memory. The owner can inspect and retry its status separately. Apply migration
`0011_chat_taste.sql` and `0012_chat_memory_baseline.sql` (native starter
`0008_chat_taste` and `0009_chat_memory_baseline`) before adopting this server
version; older turns have no receipt and acquire their original baseline from
the prior saved Taste hash when first retried.

## Long conversations and original history

Apply `0015_chat_context.sql` (maintained personal starter `0012_chat_context`)
to enable `chat-context`. Short conversations use up to 24 completed exchanges
within a 48 KB UTF-8 JSON budget. Longer conversations keep recent exchanges and
prepare one bounded older batch per new reply, using the same selected model.
This preparation is an additional model call and can use its normal allowance.
There is no model fallback. The whole reply still has its existing time budget;
preparation has a 30-second sublimit and never starts an unbounded folding loop.

Each handoff entry cites exact original spans. A saved cursor records the turn,
role, UTF-16 offset and whether its assistant message is fully covered; offsets
never split Unicode code points. Inputs contain at most 16 spans/32 KB, with at
most 6 KB of raw text per span. Oversized sources continue from the saved cursor.
Recent oversized messages use labeled excerpts; originals are never truncated in
storage. Handoffs are derivative context, not new owner evidence or Taste.
Validation proves source quotes and scope, not perfect model interpretation.

Ordinary new Taste records preserve conversation context. Corrections, removals
and tombstones change a separate history epoch and conservatively retire earlier
context, including summaries. Imported messages never automatically enter model
context. Older unversioned turns require their exact saved Taste hash to match;
compatible originals acquire receipts when first summarized. Meal turns require
an exact Taste hash, and isolated meal decisions never consume these summaries.

`GET /chat/context?id=<chatId>` returns `state`, `entries`, `cursor`,
`remainingTurns`, `retiredTurns` and safe `error` metadata. It does not call a
model. `partial` means older eligible exchanges remain unprocessed; `failed`
requires explicit retry. A failed preparation preserves the previous usable
summary and original messages. The same failed input is not retried by each new
message: use the saved message's normal `retry:true` flow. Changed inputs or model
settings may require a new preparation. Cancellation, expired leases, changed
Taste and transferred read-only custody prevent late summary writes. Derived
handoffs are rebuilt locally and are not included in portable chat archives.

`GET /chat/search?query=<words>&chatId=<optional>&before=<optional>&limit=20`
searches original prompts/replies, including summarized, imported and retired
messages. Matching is literal, Unicode case insensitive and tolerant of runs of
whitespace; punctuation is literal, not a search operator. Results contain exact
matched text, surrounding snippets, roles, conversation/turn IDs and sequence.
At most 300 candidates are checked per page; `before` can be non-null even when
`hits` is empty. Continue with that exclusive cursor. Maximum limit is 30.
Open a hit with `GET /chat?id=<chatId>&before=<sequence+1>`; the native interface
also anchors `#turn-<turnId>`. Search does not change Taste or call a model.

The owner MCP tool `matie_chat_search` exposes the same operation. Search is local
to this instance even if another instance has matching owner/conversation IDs.
Historical statements are not current preferences, and assistant suggestions are
not owner testimony. Forgotten judgments remain absent from current model context
even though the owner can deliberately read their original conversation.

Custom hosts can use `@matestable/matie-server-sdk/chat/context` for pure bounded
span planning and evidence validation, `chat/continuity` for the personal storage
orchestration, and `chat/search` for owner-scoped search. Public result schemas
are exported from `@matestable/matie-contracts/chat-history`.

## Retry and cancellation

Reusing identical IDs/input after uncertain delivery returns saved terminal
work without another model call. A still-active request returns 409
`MATIE_CHAT_BUSY`. A failed/interrupted request stays failed until the owner
explicitly sends `retry:true`; that attempt can consume model allowance.
Retrying an older turn after newer messages is rejected. Changed input under
an existing request ID returns `MATIE_CHAT_REQUEST_CHANGED`.

To stop, abort the fetch/response reader and send `POST /chat/stop` with
`{ "id": "<requestId>" }` using a fresh, non-aborted request. The stop operation
marks saved state interrupted; aborting the stream lets its provider request
stop promptly. Saved partial text remains. A process/network failure may leave
a running lease visible until it expires; read the current state before a retry.

The reply budget is 115 seconds and 60,000 characters. The saved turn lease is
150 seconds and is extended when progress is saved. Streaming text is persisted
periodically, so the last displayed unsaved characters can be absent after a
hard interruption. A local-runner task has its own shorter limits, documented
in [local plan access](codex-local.md). No failure selects another model,
provider or billing route.

## Meal requests

Pass `meal` to `POST /chat`, or use the owner MCP `matie_recommend`. The server
constructs its own prompt from the meal and performs the recommendation in an
isolated culinary context. It does not use ordinary chat history, personality,
Writing Voice, biography or inferred spending capacity for this decision.
The meal request must include exactly one primary JTBD goal and distinct goal,
constraint and venue IDs; semantic checks supplement the JSON schema.

The structured decision is returned as `turn.decision`, with the normalized
request, requirements, source IDs/quotes/revisions, comparisons, unknowns,
conflicts and readiness. Unknown dietary/availability conditions are not
guarantees. An empty public search is different from an unavailable content
service. A saved comparison cannot be replayed as current after Taste changes;
start a new request for a fresh decision. Source revisions are checked before
final persistence. A later read is a saved historical result, not a claim that
restaurant information is still current.

## Fetch-only example

The package ships `examples/raw-client.mjs`, with no Matie SDK imports. It works
in an authenticated same-origin browser or against another host's documented
session adapter. It does not invent a universal owner API key. Do not supply a
trusted identity header directly to an exposed application.

```js
import { createRawMatieClient } from './raw-client.mjs';
const matie = createRawMatieClient({ baseUrl: '/api/personal' });
const document = await matie.document('flavour');
const field = document.fields.find(item => item.id === 'flavour:judgments');
await matie.saveField({ cabinet: field.cabinet, field: field.id,
  version: field.version, value: 'I enjoy balanced broth.' });

const message = { chatId: crypto.randomUUID(), requestId: crypto.randomUUID(),
  text: 'How can acidity balance a rich soup?' };
const controller = new AbortController();
const turn = await matie.chat(message, {
  signal: controller.signal,
  onEvent: event => { if (event.type === 'text') renderTextDelta(event.text); },
});
renderSavedReply(turn.reply);
```

The host supplies `renderTextDelta`/`renderSavedReply`; render text safely, not as
untrusted HTML. Keep the request IDs with the local draft for recovery. The
example rejects credential forwarding outside its configured mount, redirects,
unsupported response versions, oversized frames, failed terminal turns and
truncated streams. It never retries inference automatically. Customize the
explicit response-size limit for large documents instead of disabling limits.

## Hosted chat adapters

The `./chat/context` export provides the original-span planner, UTF-8 limits,
source quote validation and `handoffInstructions` for adapters outside the personal
D1 store. A host can represent each original message as one HistorySource with
its real role and an empty opposite field; it must not fabricate paired messages.
Keep its IDs/order stable, seal the originals covered by a cursor and retire the
handoff when source eligibility or destructive Taste state changes.

The adapter owns account authorization, durable storage and active-request fencing.
Check the same task/lease/version and current evidence inside the summary commit;
never accept a late model response after cancellation or transfer. Preserve raw
messages independently. A durable queue should store a verifiable transcript
receipt and re-read original rows, not duplicate an unbounded conversation in its
job payload. Partial summaries must disclose unsummarized history. Generated
context is not durable Taste and must not enter isolated meal assessment.

Matestable's hosted own-Matie adapter follows this contract while keeping public
community conversations and editorial workflows in their existing authorization
scopes. This is not automatic synchronization with a personal Site.


## Original-message search adapters

`@matestable/matie-server-sdk/chat/search` exports `historySearchPattern`,
`historySearchSnippet`, `historySearchPage`, `HistorySearchRow`, and the existing
`searchPersonalChat` personal-store adapter. The core matcher treats punctuation
literally, normalizes query whitespace, and verifies Unicode case against exact
original text. Its SQLite LIKE prefix is only a coarse candidate filter.

A custom adapter must authorize its reader before querying, restrict candidates
to the correct account and conversation/recipient scope, fetch at most 301 rows
in descending stable numeric sequence, and pass a validated limit (1–30) to
`historySearchPage(rows, pattern, limit)`. Each row carries `id`, `chat_id`,
`sequence`, `title`, `created_at`, `status`, `prompt` and `reply`. For stores with
individual messages, fill only the actual role's text and leave the other empty.
Do not manufacture paired turns or index derived handoffs as original evidence.
The response verifies up to 300 candidates and returns `before` when more remain,
even if the current candidate page has no exact matches. A cursor is not access
permission; every page must reapply the same scope and full-query verification.

Matestable exposes its authenticated adapter at
`GET /api/mate/matie/chat-messages?mate=<displayed-matie-id>&query=<words>`.
Optional `chatId`, `before` and `archived=1` narrow this reader's scope. The response
uses `ChatSearchResult`; `turnId` is the actual hosted message ID and `sequence` is
its local ordering cursor. Complete stored messages use `completed`, retained
partial replies use `interrupted`. These are saved-message states, not claims
about the truth or present-day eligibility of their content. The route is private,
uncached and readable after custody becomes read-only. It never queries a personal
Site. Hosted `chat-history?q=...` searches conversation titles; exact original
message matches are supplied separately in the same native history menu.

## Compatible model reasoning and output limits

`PersonalModel.reasoningEffort` is optional. When provided, the compatible
adapter sends it as `reasoning_effort`, or as OpenRouter's documented
`reasoning.effort` for the `openrouter.ai` endpoint; omission leaves the provider's default
untouched. Supported values are `none`, `minimal`, `low`, `medium`, `high`,
`xhigh` and `max`, but each provider/model supports its own subset. Unsupported
settings produce the normal recoverable provider error, without a model change.
This setting applies to the OpenAI-compatible route, not the local plan runner.

The `model-reasoning` capability advertises this setting. The maintained UI hides
it for older servers and offers Provider default to omit the parameter. Existing
saved settings are not rewritten on upgrade. New instances use OpenRouter's
`deepseek/deepseek-v4.1-flash-1214`, low effort and a 16000-token output ceiling.
Reasoning tokens share that ceiling with visible output; the ceiling is not a
promise that a particular comparison will fit. A length-limited reply remains
failed/retryable and cannot become a validated meal decision.

The exact former `deepseek/deepseek-flash-latest` ID was rejected by OpenRouter
during real acceptance. Existing owners choose a replacement explicitly in
Connections & models. Never rewrite historical model labels in saved turns.
See [OpenRouter reasoning controls](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)
for provider-specific effort support and token accounting.

Meal comparisons bind the exported judgment schema to the retrieved restaurant,
source and requirement IDs and pass it as `outputSchema` to the
text-model adapter. Compatible endpoints receive strict `response_format` JSON
Schema; OpenRouter requests require parameter support from its selected endpoint.
Unsupported providers fail explicitly without silently changing models. Custom
adapters must honor the requested structure; final schema, exact quote, source
freshness and coverage validation still run in the domain service. The local
plan runner places the schema in its prepared instructions and retains its
existing wire contract. Real plan inference is a separate acceptance gate.

For meals, the model selects from numbered verbatim passages. All source text is
retained across those passages; none is silently truncated. Candidate and check
objects are keyed by the known restaurant and requirement IDs, and each
candidate's evidence choices are restricted to its restaurant. The server maps
selected passage IDs back to original source IDs and exact quotes, returning
the unchanged public `MealDecision` shape. Custom model adapters should honor
the provided output schema instead of hardcoding an internal response shape.
