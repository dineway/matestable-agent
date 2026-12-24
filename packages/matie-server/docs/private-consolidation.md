# Private Taste organization

Private organization is a derived index over the owner's existing culinary
judgments. It preserves the six cabinets, custom fields, original wording,
evidence, revisions and explicit constraints. It does not rewrite judgments or
turn a model interpretation into a confirmed fact. Public Taste remains a
separate projection of eligible confirmed evidence.

Apply migration `0016_private_consolidation.sql` (maintained starter
`0013_private_consolidation`) before enabling this capability. Query
`GET /capabilities` for `private-consolidation`; package installation alone does
not apply migrations. The current source candidates are unpublished local
artifacts, not evidence of registry availability.

## Saved interpretations

Each interpretation has a stable ID, kind, text and at least two exact current
judgment references with versions and quotes:

- `equivalent`: possibly the same meaning, scope and conditions. The server
  rejects equivalence across fields or evidence bases. All originals remain
  individually addressable; repetition does not increase confidence.
- `tension`: a possible disagreement to clarify. It does not choose a winner,
  treat recency as proof or waive a dietary boundary.
- `connection`: a possible relationship between culinary knowledge, standards
  and exploration. An aspiration does not become an established preference.

The model must cite supplied current words. Schema, size, identity, quote and
version checks reject unsupported proposals. These checks prove provenance,
not perfect semantic interpretation. Owners can inspect originals, correct them
through the existing inline editor or dismiss an incorrect interpretation.

`GET /taste/connections?query=&offset=0` returns up to 20 current connections,
`reviewed`, `total`, `totalConnections` and a nullable `nextOffset`. The optional
query is lexical. Only the verified owner can read this result; maintenance
keys cannot read it. `POST /taste/connections/dismiss` accepts `{ "id": "…" }`.
Dismissal preserves original judgments and is idempotent. Its identity depends
on the supporting IDs/versions, not the generated wording or connection kind,
so a rewritten summary cannot bypass the owner decision. Changed underlying
evidence can be evaluated again. Stale IDs return `TASTE_CONNECTION_CHANGED`.

Retain returned IDs unchanged. For another server implementation, the identity
is the lowercase SHA-256 hex digest of UTF-8 JSON for
`["taste-connection", [[id, version], ...]]`, with the distinct evidence pairs
sorted by ASCII ID order and compact JSON separators. The kind, generated text
and review policy are deliberately outside this identity.

The private MCP tools `matie_taste_connections` and `matie_dismiss_connection`
provide the same owner operations. `matie_recall` can use a matching connection
to find its supporting judgments even when the query does not repeat their
words. Returned interpretations are labeled and reference original versions;
only connections whose full support is present in that result page are included.

## Bounded maintenance

`PersonalTasteMaintenance`, exported from `@matestable/matie-server-sdk/maintenance`,
coordinates private organization and Public Taste. Existing `PersonalMaintenance`
remains the public-projection-only service. `PersonalConsolidation` is exported
from `taste/consolidation/personal` for hosts that need just the private task.
All services require an authenticated owner and writable custody.

Normal successful mutations can defer combined maintenance through the host's
background adapter. Opening the owner overview may resume pending work. Reading the maintenance status alone never starts a model call. A fresh scheduled client can call the existing protected
`GET /maintenance/status` and `POST /maintenance/run`. One to four requested steps
are shared across both tasks, not multiplied per task. Aggregate status includes
individual `tasks` so private failure is not confused with a public projection
failure. HTTP 200 can still mean pending, running or needs-attention.

Each private step compares up to four unreviewed or changed focal notes with
current neighbors. The complete input is capped at 24 judgments and 32 KB of
UTF-8 JSON. Candidate selection uses local word relevance and related fields;
it is not exhaustive semantic search or a claim that every conflict was found.
Receipts record reviewed fingerprints and considered/supplied counts. Corrected
notes become pending again. Writing Voice, raw source biographies and host
transcripts are not inputs. A single eligible note needs no model comparison.

The selected model performs at most one call per private step, with a 25-second
limit. There is no extra provider or fallback billing route. Completed receipts
avoid repeated inference. A transient interruption can be retried once for the
same input after a short delay. A new worker can reclaim an expired first lease.
Invalid evidence and exhausted limits stay stopped. A changed input or model
gets its own fingerprint. A successful check of the saved model resumes jobs
blocked on its connection. Opening Taste with a restored key or paired device
also resumes eligible work through the host's deferred executor.
Leases, source checks and the owner's current revision fence concurrent, stale,
cancelled and transferred work. Failures preserve original notes and valid prior
connections. An interrupted remote request may already have used model allowance.

## Use in chat and restaurant decisions

Current connections help select supporting judgments and expose conditions or
possible tensions in the independent culinary context. Every admitted connection
must bring its complete original supporting judgments into that context. The
combined judgments/connections budget is 20 KB; explicit confirmed boundaries
remain separate and mandatory. Connection IDs cannot replace original Taste IDs
as evidence in a restaurant assessment or create new memories from a chat reply.

Source corrections/forgetting immediately withdraw dependent connections on
read. The next maintenance step rebuilds from current evidence. Owner dismissal
also changes the response baseline and retires older conversation context so an
ignored interpretation cannot return through a cached handoff. Rebuilding a
derived index alone does not interrupt a reply based on unchanged owner evidence.
Private connections are never sent to the anonymous restaurant content service
or treated as Public Taste input.

## Portability and custom hosts

Archive version 4 preserves owner dismissals, with optional original conversation
history. Generated connections and processing receipts are rebuilt in the new
instance, not exported as new evidence. Versions 1–3 cannot carry these owner
decisions; exporting to them fails explicitly when dismissals exist. See
[portability](portability-api.md#private-interpretation-decisions-archive-v4).

The public `taste/consolidation` export provides bounded planning, proposal
validation, current-source filtering, stable interpretation identity and context
admission. Schemas live in `@matestable/matie-contracts/taste-consolidation`.
Keep host authentication, persistence, model secrets and instance configuration
outside the package. A custom adapter must preserve source versions, dismissals,
atomic custody checks and the original-versus-derived distinction.

## Shared hosted processing

`generateConsolidation(plan, model, signal)` and `consolidationInstructions` are
exported from `taste/consolidation`. Both the personal runtime and Matestable's
host adapter use this same bounded model request, JSON parsing and exact-source
validation. A custom host can supply its existing model transport; it must not
send raw profiles or conversation transcripts as comparison input.

The host remains responsible for authenticated ownership, current evidence and
version mapping, durable leases, bounded retries and an atomic final source check.
The Matestable adapter uses its existing operation queue and CMS ownership. It
records actual structured-preference versions, including clears, alongside its
normal memory revisions. Private interpretations and source receipts remain
separate from Public Taste and public writing. They are not synchronized with a
personal Site merely because both use this package.
