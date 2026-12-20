# Original conversations and complete Character transfer

Archive version 6 preserves the existing v5 Taste/Avatar manifest and adds
`transcripts`, an original-message format. It also permits Character `description`
and `creationTheme`. Versions 1–5 keep their previous representation and signatures.
A receiver needs migration `0018_original_transcripts.sql` for version 6.

## Original messages

`transcripts.conversations` contains stable IDs, titles, source origins, timestamps,
archived/pinned state and ordered messages. Each message keeps its actual role,
text, completion state, context label, known citations, recorded judgment versions
and attachment IDs. Unpaired greetings and successive assistant messages stay
separate. A partial reply remains partial; no user message or model identity is
invented. Only allowlisted provenance is exported, never a raw task workspace or
provider credentials. Original metadata and text are historical, not current facts.

`transcripts.files` contains canonical base64, MIME type, byte count and SHA-256.
Validation checks references, unique identities, canonical bytes and hashes before
an atomic restore. Files use the instance’s object storage and the shared durable
restore lease/cleanup ledger; they are never stored as large D1 strings. Original
messages have separate rows and bounded insert chunks. This respects the
[D1 2 MB row/string limit](https://developers.cloudflare.com/d1/platform/limits/). Owner-authenticated downloads return exact destination-local
bytes with attachment disposition and no-store. They do not fetch the old origin.
The format supports 500 conversations, 10,000 original messages, 500 attachments
(up to 10 MiB each), within the combined 32 MB archive. Over-limit or invalid data
fails explicitly; it is not truncated to make a move succeed.

Private history remains optional. `includeHistory:true` includes both native
paired turns (`history`) and imported originals (`transcripts`). Without it,
originals are omitted deliberately. Requested originals cannot be down-converted
to an older archive. Imported originals are read-only history: no task is resumed,
no retry is enabled and no message is admitted as new Taste or model context.
They remain searchable and re-exportable after their source is offline.

## Read without adopting the standard interface

Use the host's verified owner authentication with these default-mounted routes:

- `GET /api/personal/chat/originals?query=broth&offset=0` lists matching titles.
- `GET /api/personal/chat/originals?id=ID&query=broth&offset=0` reads matching
  original messages; omit query to read the conversation in original order.
- `GET /api/personal/chat/original-file/FILE_ID` downloads a referenced file.

List pages contain 30 conversations; message pages contain 50 messages. Use the
returned `nextOffset`, with the same ID/query, until it is null. File metadata
in message responses excludes its bytes. `sourceOrigin` identifies provenance,
not an endpoint the new instance must contact. The OpenAPI document describes
response shapes; `@matestable/matie-contracts/transcripts` supplies public types.

The owner-only MCP tool `matie_original_history` provides the same original-text
list/search and message view under its `original` result property, using optional `id`, `query` and `offset`. It does not
learn from history or expose file storage keys.

The native Astro Chat panel searches native chat and original imported messages
from one search entry, and provides archived labels,
source citations and authenticated downloads. Continuing starts a new local
conversation. Character settings expose the transferred description; avatar
creation defaults to the transferred creation theme when no local job exists.

## Browser file handoff

For private instances where an agent has no direct API grant, the shared Data
controls support a file handoff without copying credentials:

1. In the empty destination, download its destination file. Its server checks
   ownership, writable custody and the same emptiness conditions used by restore.
2. On the source, select that file, retain/delete and optional history, then
   prepare the transfer file. Both supported formats are checked; edits pause.
3. Restore the transfer file at the destination. Inspect its read-only data and
   download the restoration receipt.
4. Open that receipt at the source to release the old copy. Retention is applied
   transactionally, and a signed release file is downloaded.
5. Open the release at the destination to activate it. Never use disaster recovery
   for a prepared transfer. Before release, cancellation reopens only the source.

Transfer files and receipts/releases can be downloaded again after interruption.
A destination file is a point-in-time capability check, not an authorization token;
restore still checks the current owner, empty state and revision atomically.
Another client can use the same documented HTTP handoff directly. The complete
archive, digest, destination receipt and source signature remain authoritative.
