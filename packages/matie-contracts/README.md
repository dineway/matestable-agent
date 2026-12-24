# @matestable/matie-contracts

Shared TypeScript definitions and runtime schemas for Matie's Taste, chat, restaurant recommendations, memory portability and travel APIs. Use this package to validate data or build an independent client/server without importing the standard interface or runtime.

The package contains no UI framework, database access, model execution or credentials. Its schemas use Zod and work in browsers, Node.js and Cloudflare Workers.

## Install

```sh
npm install @matestable/matie-contracts
```

Pin the version tested with your client and server. Install `@matestable/matie-client-sdk` for the standard Astro interface and HTTP client, or `@matestable/matie-server-sdk` to run an independent Taste Agent.

## Chat messages and saved restaurants

Chat accepts up to six published restaurant IDs and three private image or PDF references per message. A bookmark records the public ID, name and city separately from the conversation. The selected model receives only files explicitly attached to a message.

## Validate a response

```ts
import { tasteDocumentSchema, type TasteDocument } from '@matestable/matie-contracts/taste-ui';

const response = await fetch('/api/personal/taste/document?cabinet=flavour', {
  credentials: 'same-origin',
  headers: { 'Matie-API-Version': '1' },
});
if (!response.ok) throw new Error(`Taste request failed: ${response.status}`);

const document: TasteDocument = tasteDocumentSchema.parse(await response.json());
console.log(document.name, document.fields.length);
```

A schema validates a value's shape. It does not authenticate a caller, establish the truth of evidence, authorize a mutation or resolve a stale revision. Preserve those checks in your host.

## Prepare an optimistic edit

```ts
import { tasteFieldChangeSchema } from '@matestable/matie-contracts/taste-ui';

const change = tasteFieldChangeSchema.parse({
  cabinet: 'flavour',
  field: 'flavour:judgments',
  version: savedField.version,
  value: 'I enjoy gentle acidity.',
});
```

Obtain `savedField` from the current authenticated document before building the change. If the server returns a conflict, fetch the latest document and reconcile the owner's intent; do not invent a revision or discard their draft.

## Read a chat stream

```ts
import { chatEventSchema } from '@matestable/matie-contracts/chat';
import { sseData } from '@matestable/matie-contracts/stream';

// response is an authenticated text/event-stream response from the chat API.
if (!response.ok || !response.body) throw new Error('The chat request failed.');
for await (const data of sseData(response.body)) {
  const event = chatEventSchema.parse(JSON.parse(data));
  if (event.type === 'text') process.stdout.write(event.text);
  if (event.type === 'error') throw new Error(event.message);
}
```

Use the `saved` event to acknowledge persistence and `done` to identify a completed turn. An ended connection alone is not a completion event. Keep stable chat/request IDs for supported retry and recovery operations. In a browser, append text to your interface rather than using `process.stdout`.

## Export guide

| Export | Contents |
| --- | --- |
| `taste-ui` | Taste documents, fields, overview, evidence and edit schemas |
| `taste-cabinets`, `taste-fields`, `taste-projection` | Domain classification, fields and public projection contracts |
| `dining-preferences` | Private dining constraints, styles and currencies |
| `meal`, `dining/jobs`, `dining/context`, `dining/venue` | JTBD goals, requirements, decisions and restaurant context |
| `chat`, `stream`, `conversation-taste` | Persisted turns, streaming events and memory-update receipts |
| `personal`, `personal-settings` | Personal instance state, Character and model settings |
| `maintenance`, `model-runner` | Scoped maintenance and paired local model connections |
| `content`, `social` | Published restaurant evidence and deliberate social capture |
| `travel/types`, `travel/personal-game`, `travel/schemas`, `travel/media` | Travel state, local rules, public projection and generated keepsakes |
| `avatar`, `personality`, `media` | Character presentation and media descriptors |
| `errors`, `timestamps`, `text/unicode` | Shared errors and serialization helpers |

Import the documented subpath you need. The package does not provide a root barrel that loads every domain. Use `z.infer` with exported schemas or the exported TypeScript types. Where input defaults differ from stored output, distinguish Zod input and output types.

The `official-playground` entry point exposes the shared owner menu and
character tabs. Use `tasteIntervention(code)` from `maintenance` only for a
blocked task on a writable copy. It returns an action for an owner-fixable
problem. An unknown error or a routine job has no owner action.

## Versioning and interoperability

Package versions, HTTP API versions, storage migrations and archive formats are separate. HTTP clients advertise `Matie-API-Version: 1`; query the server's capabilities before using an optional operation. A package version does not imply that every host has enabled every capability.

Stable public exports follow semantic versioning. Supported client/server combinations and migration prerequisites are documented with each release. Adding an optional response field can be compatible; removing required data or changing domain meaning requires explicit migration. Preserve the documented canonical archive representation and signatures when implementing your own server.

Keep the selected version's documentation with a pinned installation. Owner-controlled updates must not silently change model billing, memory custody or game authority. A database backup and a dependency lockfile solve different recovery problems.

For operation paths, authorization and errors, see the [server SDK](https://www.npmjs.com/package/@matestable/matie-server-sdk) and its included OpenAPI/MCP documentation. For native Astro components and the headless transport, see the [client SDK](https://www.npmjs.com/package/@matestable/matie-client-sdk).

## License

MIT. See [LICENSE](LICENSE).

`@matestable/matie-contracts/chat-history` exports `chatContextSchema`,
`chatSearchInputSchema`, `chatSearchResultSchema`, `historyCursorSchema` and the
structured handoff schemas. Context is derivative, with explicit original-text
coverage; a search hit is historical text, not a current Taste record. Use the
server's `chat-context` capability before reading handoff status. `chat-search`
is an owner-only, literal original-transcript search operation.

`@matestable/matie-contracts/taste-consolidation` provides grounded private
connection proposals, source/version references, owner dismissals and bounded
query/result schemas. Every connection remains an interpretation. Combined
maintenance status includes optional per-task status without changing the
public-only service's response. Archive format 4 preserves owner decisions while
keeping conversation inclusion explicit.

`@matestable/matie-contracts/avatar-archive` exports the portable Avatar library
schema, types, archive-local path helper and 32 MB total archive limit. Version 5
adds file bytes/hashes without exposing instance object keys. Schema validation
alone does not validate actual decoded images, custody or source references;
those remain required server checks.
