# Shared Taste domain adapters

The server SDK owns field composition and Public Taste result validation for
both hosted Matestable and personal Sites. Storage layout, authenticated owner
lookup, atomic persistence, operation leases and hosted content indexing remain
host adapters. These helpers do not authenticate callers or commit data.

## Private documents

Import `tasteTargets`, `tasteFieldDefinitions` and `privateTasteDocument` from
`@matestable/matie-server-sdk/taste/documents`.

```ts
const document = privateTasteDocument({
  cabinet: "flavour",
  cabinets: ownerCustomCabinets,
  fields: ownerCustomFields,
  notes: ownerObservationsWithSourceDetails,
  preferences: optionalLegacyDiningPreferences,
});
```

The host must load only the verified owner's data. Custom cabinets have `id`
and `name`; custom fields have `id`, `cabinet`, `label` and optional `deleted_at`.
Observations follow the browser-safe `TasteObservation` contract plus optional
`field_key` and `deleted_at`. Extra source details are preserved. Legacy notes
without an explicit field use the shared category/cabinet mapping. Deleted
fields and observations are not rendered. These inputs must come from validated
storage; the document helper is not an untrusted archive importer.

The SDK supplies the six cabinets, Writing fields and custom defaults; keeps
confirmed evidence separate from tentative interpretations; composes tags and
text; and produces opaque per-field versions. Hosted legacy dining preferences
can contribute values without changing the personal persistence model. The
optional preference adapter does not authorize disclosure to Public Taste.

Versions include both confirmed and tentative observation revisions. A new
inference cannot be silently cleared by an edit captured before it arrived.
Clients must treat versions as opaque, reload on conflict and keep unsaved text.
The first update to this SDK release changes earlier private-field tokens; it
does not require a schema migration or alter stored notes. Do not manufacture
old versions or bypass a conflict to force an upgrade.

## Public projection validation

Import `validatedTasteEntries` from
`@matestable/matie-server-sdk/taste/projection`. Supply the current allowed evidence
versions and owner edits; bounded generation batches also supply `allowedSources`.

```ts
const entries = validatedTasteEntries(modelResult, {
  versions: currentEligibleEvidenceVersions,
  edits: currentOwnerEdits,
  allowedSources: new Set(preparedBatchSourceIds),
});
```

Only the storage/domain adapter decides which evidence is eligible. Do not pass
private boundaries, Writing, generic biography or tentative claims as eligible
public sources. The validator checks the shared result schema, current evidence
and batch scope, retains nonempty applicable owner edits, excludes explicitly
blanked fields, and bounds the resulting public dining payload to 7,600 UTF-8
bytes. An edit with an existing basis needs current supporting evidence; its
edit reference alone is insufficient. Model-supplied version values are ignored
and replaced with the adapter's current versions.

Validation errors use status 422 and stable codes: `TASTE_RESULT_INVALID`,
`TASTE_EVIDENCE_INVALID`, `TASTE_EDIT_NOT_MERGED`, `TASTE_SUMMARY_TOO_LONG`.
A model-execution adapter can map these to 502 while preserving the domain code;
a caller-submitted projection keeps 422. Neither error permits replacing a
stored result or discarding owner wording. Storage adapters must still compare
the captured input revision and current operation lease atomically before
committing. A validated result can become stale while the model is running.

For intermediate maintenance batches, pass only the blanked edits until the
final merge; nonempty owner edits are required when they are supplied. Keep the
batch draft private and publish only the final validated result. This does not
change each host's scheduling/retry policy or grant an additional model attempt.

The corresponding HTTP contract remains [Taste API](taste-api.md). A custom
runtime can compose these helpers with its own authenticated database adapter
without importing Matestable CMS modules or personal database internals.

## Private field assignment and edits

Import `resolveTasteMemoryField` and `planPrivateTasteFieldEdit` from
`@matestable/matie-server-sdk/taste/fields`. Both hosted Kysely/CMS persistence and
the personal D1 store use these services; a custom server can use them without
either application's database tables.

`resolveTasteMemoryField(definitions, cabinets, { category, cabinetId, fieldKey })`
resolves a supplied or default field against the authenticated owner's current
definitions. Built-in fields must match the category's cabinet; an explicit
field cannot turn a dietary boundary into public flavour evidence. Custom
cabinet membership must match an owned cabinet. The result contains `field` and
the retained `category`, including Places & experience and custom-cabinet
categories. Invalid assignments throw status 400, `TASTE_FIELD_INVALID`; a model
adapter can map that error to 502 while retaining its domain code.

```ts
const current = await readOwnedFieldInsideTransaction();
const edit = planPrivateTasteFieldEdit(current, {
  cabinet: current.cabinet,
  field: current.id,
  version: submittedVersion,
  value: submittedText,
});
if (edit.changed) {
  // The adapter guards this entire replacement against concurrent changes.
  await retireOwnedObservations(edit.retired);
  await saveOwnerFieldValue(edit);
}
```

The edit planner normalizes the input and validates the captured field version
before considering a no-op. It returns the normalized field/cabinet/value,
`changed`, all confirmed and tentative observations in `retired`, a safe retained
`category`, and the typed `preferenceValue` for hosts with legacy preference
storage. An unchanged displayed value still replaces tentative observations when
the owner explicitly submits it. An empty value retires the old observations
without creating an empty judgment. A stale request never silently acknowledges
new evidence it has not seen.

Numeric syntax, range, currency/style options and individual preference text
limits use the shared preference schema. Hosts storing a complete legacy
preference object must also retain its existing cross-field validation, such as
the currency requirement for numeric budgets. This service does not remove that
host adapter responsibility or infer missing values.

Retained dietary/budget boundaries and Writing categories take precedence when
replacing a combined custom field; a field edit cannot implicitly make them
eligible for Public Taste or turn Writing into recommendation evidence. Place
experience keeps its category. The service does not infer sensitivity from free
text; source classification and owner intent still require grounded capture.

The planner throws `TASTE_FIELD_CHANGED` (409), `TASTE_FIELD_NOT_FOUND` (404),
or input/value errors (400). The personal adapter retains its existing
`TASTE_CHANGED` wire code for a version conflict. These helpers do not authorize
the caller or write data: enforce owner/custody, current revisions and transaction
or D1 batch atomicity at commit. Preserve original sources and revision/tombstone
records, and invalidate dependent searches/projections after changed evidence.

## Conversation writes and retries

Import `groundedConversationChanges`, `conversationEvidenceText` and
`requireConversationTasteBaseline` from
`@matestable/matie-server-sdk/taste/conversation`.

Ground proposals in the latest owner message and supplied current memory IDs and
versions. Source material and older conversation text cannot authorize an owner
correction or forgetting. Save selected evidence excerpts, not unrelated message
context. Grounding validates provenance; it does not prove that the model's
interpretation is correct. Inferences still require owner confirmation.

Capture an opaque Taste baseline when accepting the owner message. It must cover
the relevant stored judgments, revisions and tombstones; a cabinet-editing host
must also include the current field definitions and values. Keep this baseline
in private durable metadata and preserve it across duplicate sends, failed model
requests, process restarts and manual or scheduled retries. Never replace it with
the current baseline when retrying. Do not send it to the model or browser.

Before committing proposed memory or field changes, call
`requireConversationTasteBaseline(original, current)` inside the same guarded
transaction as the changes and completed reply. The helper throws status 409,
`MATIE_CHAT_MEMORY_STALE`, if the original value is missing or differs. Present
its instruction to send a new message, clear invalidated partial claims, and do
not automatically retry that mutation. Replies without proposed Taste changes
may continue under the host's ordinary evidence checks. Existing lease, ownership,
custody and concurrent revision checks remain necessary.

The personal adapter retains its original saved Taste hash; its migration can
reuse the previous stored hash for older failed turns. The hosted adapter stores
the baseline in private message metadata. Historical hosted messages lack a
trustworthy original baseline, so they can receive read-only replies but need a
new owner message to change Taste. No historical message or memory is deleted.
The baseline is local concurrency metadata, not a portable archive signature or
an authorization credential.

## Shared public eligibility

The contracts package owns `publicTasteEligible`. Both hosted and personal
projections exclude boundaries, writing, tentative judgments, forgotten evidence
and the legacy Places & experience category. That legacy category can contain
private location details even when a field groups it with dining occasions.
Moving or organizing a note never grants permission to publish it. Private
notes remain available to their owner and in authenticated Taste archives.
