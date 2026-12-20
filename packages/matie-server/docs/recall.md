# Local Taste recall

Import `rankTasteRecall`, `selectTasteRecall` and `recallEvidence` from
`@matestable/matie-server-sdk/taste/recall`. These functions run locally and do not
call a model, Matestable, an embedding API or a separate search service.

```ts
import { selectTasteRecall, recallEvidence } from
  '@matestable/matie-server-sdk/taste/recall';

const selection = selectTasteRecall(currentCulinaryRecords, '清鲜汤底如何判断？', {
  recent: admittedLocalUserMessages,
  maxItems: 40,
  maxBytes: 20_000,
});
const modelRecords = selection.entries;
const versionsUsed = recallEvidence(modelRecords);
```

Supply **current culinary records only**. Each has `id`, `version`, `text` and
`basis`; provide `field` (or `category`), `sourceId` and `updatedAt` when available.
Filter deleted records and unauthorized material before calling. Do not pass raw
social profiles, source biographies, archived chat or public game fiction as
memory records. The selector is not an authorization or semantic privacy filter.

## Admission and budgets

- Unicode word segmentation handles Chinese and normalized Latin words. Simple
  English plural normalization is supported. Scores are relative lexical weights,
  never model confidence or semantic similarity. Synonyms and cross-language
  paraphrases can be missed; a no-match is not proof that no preference exists.
- Specific questions admit matching records only. Thin follow-ups such as
  “为什么？” can use the last two **supplied** recent messages. A topical question
  does not inherit unrelated terms from an earlier topic. The personal runtime
  supplies only local history admitted under the current Taste fingerprint.
- An empty query browses records. A question explicitly asking about “my saved
  preferences” requests profile context. `profile: true` also requests it.
  Owner chats use `asksForDiningAdvice` for ordering and meal suggestions,
  including short follow-ups. This allows “What would you order?” to use
  a standard about balancing rich dishes with acidity even without matching
  words. A question about one ingredient still uses lexical recall.
  Explicit memory searches keep their original scope.
  Profile admission rotates across fields
  in ranked order so one large field cannot crowd out every other dimension.
  Entries without word overlap are marked `profile`, not lexical matches.
- Exact equivalent wording is grouped only within the same field/category and
  basis. `equivalentEvidence` preserves the other source IDs and record versions.
  Use `recallEvidence(entries)` when recording dependencies or validating explicit
  correction/forget targets. Grouping never deletes the stored records.
- Each admitted statement remains complete, including conditions and negation.
  An oversized item is skipped and later fitting items remain eligible. `maxBytes`
  counts serialized UTF-8 bytes of the returned array, including metadata. Default
  limits are 40 entries and 20,000 bytes. Query tokenization examines at most 8,000
  characters and 80 terms; record indexing accepts up to 2,000 terms from 8,000
  characters, above the personal store's 2,000-character record limit.

`summary` includes method, mode, examined/returned counts, bytes and reason counts.
`decisions` identifies every input record as selected, profile, duplicate,
unrelated or omitted by the item/byte budget. Keep the full trace in owner/debug
tools; send only the bounded selected records and summary to a model.

## Runtime integration

Personal chat and hosted private Taste conversation use this selector. Private
meal decisions explicitly request profile coverage. All confirmed boundaries are
included separately; if their serialized UTF-8 context exceeds 16,000 bytes, the
runtime returns `MATIE_BOUNDARIES_TOO_LARGE` instead of silently dropping them.
Tentative interpretations never become confirmed boundaries.

The personal context identifies source statements, owner corrections and
interpretations. This identifies provenance; it does not claim an owner-edited
memory is an original verbatim source quote. Source bodies are not included.

The private `matie_recall` MCP tool uses the same ranker, retains all independently
editable records and existing pagination, and adds `selection` metadata. Empty
queries browse; queries may include Chinese. Tags remain searchable. Corrections
and forgetting affect the next read immediately; there is no stale side index.

Original transcripts, long-chat summaries and private consolidation are separate
mechanisms. This module does not implement them, and does not change the platform's
public recommendation ranking or Public Taste projection policy.

## Shared culinary decision context

Use `selectCulinaryContext` from `@matestable/matie-server-sdk/taste/context`
when implementing a host adapter for private chat or meal decisions. Supply
owner-authorized records with `id`, `version`, `source_id`, `category`, `text`,
`basis`, `updated_at` and optional `field_key`, `corrected` and `deleted_at`.
Pass current validated connections through `options.connections` and use
`profile: true` for restaurant decisions. The selector excludes writing and
retired records, preserves complete confirmed boundaries and returns the
`matie-culinary-context-1` contract. It cannot classify arbitrary prose: the host
must classify culinary evidence before it becomes a record.

```ts
import { selectCulinaryContext, culinaryEvidenceHash } from
  '@matestable/matie-server-sdk/taste/context';
import { culinaryContextSchema, mealBoundaryRequirements } from
  '@matestable/matie-contracts/culinary-context';

const taste = selectCulinaryContext(ownerRecords, mealDescription, {
  profile: true,
  connections: currentConnections,
});
const receipt = culinaryEvidenceHash(ownerRecords, ownerDismissals);
const input = culinaryContextSchema.parse(taste);
const requirements = mealBoundaryRequirements(input, {
  budgetPresent: false,
  budgetOccasion: 'everyday',
});
```

The strict contract admits only culinary records, source/version references,
supported tentative connections and selection coverage. Boundary context is at
most 16,000 UTF-8 bytes; judgments plus connections are at most 20,000, and the
complete context at most 40,000. A large ordinary library selects complete
records and reports omissions. Excess confirmed boundaries fail explicitly.
Neither omission nor lexical rank measures preference strength.

`mealBoundaryRequirements` makes each applicable saved boundary a separate
check. Explicit meal budgets override the saved occasion budget; retained budgets
keep their own currency. Current allergy handling, availability, travel time or
meal cost cannot be established by archived material. Keep these checks unknown
until the host has appropriate current evidence. Tentative interpretations never
become hard requirements.

`culinaryEvidenceHash` is a semantic receipt: changes to text, category, field,
basis, source or deletion, and owner dismissals, invalidate it. Publication flags
and version increments with unchanged culinary meaning do not. Recompute before
sending or accepting work. The host must also enforce ownership, access and source
availability; this hash grants no access. Do not put private context or saved
boundary checks into other Mates' model requests.

Saved personal `MealDecision` results add an optional `tasteContext`. Older saved
results remain readable without it. Render the captured context, not current
edited memory, using `culinaryContextReading` from the contracts export. The
standard native Astro comparison renders it under “Taste used for this meal”.
