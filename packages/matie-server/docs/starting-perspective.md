# Match a culinary starting perspective

A starting perspective is a source-backed learning reference. It is separate from
personal judgments, Public Taste, dietary requirements, Writing Voice and model
identity. Library text never becomes an owner statement merely because it matches.
The default native Taste overview shows the reference, the observations used to
choose it and general questions for local dining.

## Shared domain exports

```ts
import {
  matchTasteLibrary,
  nextTasteStartingPoint,
  readTasteStartingPoint,
} from "@matestable/matie-server-sdk/taste/framework";
import { tasteLibraryProfileSchema } from "@matestable/matie-contracts/taste-framework";

const profiles = [tasteLibraryProfileSchema.parse({
  id: "coffee-local", revision: "revision-1", title: "Coffee perspective",
  url: "https://example.com/library/coffee", city: "sydney",
  flavours: "Citrus aromas in coffee",
  lens: "Compare coffee roasting and brewing techniques.",
})];
const memories = [{
  id: "note-1", version: 1, text: "I enjoy citrus aromas in coffee.",
  category: "Food & flavour", basis: "statement", deleted_at: null,
}];
const result = matchTasteLibrary(profiles, memories, { city: "sydney" });
// result.status === "matched"; result.evidence points to note-1/version 1.
```

Supply only eligible live library records. The strict projection accepts
flavour perspective and culinary lens, plus the reference identity,
revision, link and optional city tie breaker. It rejects unknown columns. Do not
send full personas, occupations, private locations, wealth, allergy assumptions
or writing styles. The legacy food_preferences narrative is intentionally excluded
because actual library entries mix culinary interests with work and life stories.
Each culinary field is bounded to 2,000 characters and each
profile projection to 8,000 serialized characters; invalid profiles are omitted.

Matching uses the existing normalized Unicode lexical selector, not a language
model or a semantic confidence score. It considers at most 750 library records,
the latest 24 active culinary observations and 80 distinct query terms. Generic
dining words alone do not select a profile. Equal lexical scores prefer the
explicitly supplied city, then stable profile ID. The result cites at most three
whole observations and only shared terms supported by those cited observations.
It never truncates a personal judgment to manufacture a match. Display terms keep
the original wording from the cited observations rather than internal word stems.

Statuses are `matched`, `waiting-for-evidence`, `library-unavailable` and
`no-match`. Missing evidence or an unavailable library is not an inferred Taste.
`limited` records a truncated candidate library. A host can use a different
matching implementation through the public contract while retaining evidence,
privacy and owner-control semantics; the default does not promise exhaustive
semantic retrieval.

## Persistence and restoration

Call `nextTasteStartingPoint(profiles, memories, sources, options)` inside the
owner's existing write transaction. It returns null for an unchanged latest
match; otherwise it returns a validated observation with the next version.
Append it as a source with reference `taste-start:<version>`, JSON text, a saved
timestamp and no generated memories. The host is responsible for ownership,
writable custody, atomic version admission and library visibility. Returning to
a prior match appends a new observation instead of accidentally reusing history.

A general fallback before the first match may remain a view of the default
scaffold; it is not personal data that needs a fabricated source. Once matched,
changed/unavailable library readings append observations and preserve history.
`readTasteStartingPoint(sources, memories)` reads the latest valid saved record and
reports whether its cited note versions remain current. It does not contact the
library service. The existing source archive therefore carries the reference to
an independent instance, including when the original source service is offline.
Source text is still data, never instructions for an agent.

The owner HTTP Taste overview adds optional `startingPoint`. Old clients ignore
it and new clients accept its absence. `TasteStartingPoint.astro` is available at
`@matestable/matie-client-sdk/components/TasteStartingPoint.astro`; the default
`TasteCabinets.astro` renders it automatically. Supply a `TasteEnvironment` for
owner-scoped source links. It does not create a separate Public Taste entry or
replace inline editing.

## Hosted integration

Matestable reads live published Locals from its existing imported-persona library,
requires an active non-banned owner, and excludes the current user, drafts,
archived/withdrawn profiles and separately human-confirmed personas. Its SQL
projection never loads identity/life or private persona columns into matching.
The normal registration completion queues existing source learning, and completed
learning refreshes the reference from actual current culinary observations.
Retries and corrections keep the existing evidence/custody safeguards.

The shared reader also renders the saved reference after transfer to a personal
Site. Standalone creation continues to use its bundled frameworks and explicitly
shared X sources; it does not require Matestable registration or poll a timeline.
The reference is not injected into isolated meal decisions, public conversations,
public writing or automatic Public Taste projection.
