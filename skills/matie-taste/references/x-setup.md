# Optional first Taste from X

Use the personal Site's native MCP after owner binding. These tools do not fetch
X, run a timeline collector or require a Matestable account. Matie Taste reads
the owner's supplied account link using available connected research or
browser tools and passes only the actual attributable culinary material.

1. Read `matie_x_status` to resume existing setup and avoid repeating imports.
   For an existing account, retain its current `version` and `initialCaptureOpen`.
   If these fields are absent, update the SDK before trying to revise its setup.
   Read `matie_taste_frameworks` for the bundled local-diner learning lenses and
   `matie_taste_cabinet` for existing fields when mapping evidence.
2. Open the actual X account and relevant original posts. Read the visible post
   text and attribution; a title, search snippet or link alone is not the full
   source. If X is inaccessible, record `access: "unavailable"` with the actual
   reason. Do not invent posts or import biographical profile text as Taste.
3. For each relevant original post, call `matie_learn_x_post` with
   `intent: "initial-setup"`, the owner's supplied `profileUrl`, the original
   `postUrl`, actual text and observed date when available. Use `original: true`
   only for that account's own words; reposts and embedded quotations are not
   personal assertions. If no culinary judgment is supported, an empty memories
   list can preserve the captured source without inventing a preference.
4. Each proposed judgment includes an exact `quote` from the captured text.
   A `statement` must itself quote the original words; paraphrases and uncertain
   interpretations use `inference`. Use the existing culinary fields; exclude
   occupation, wealth, general life history, Writing Voice and unrelated posts.
   Do not infer allergies, budgets, visits or dietary constraints from a persona.
5. Match the available culinary evidence to one framework, then call
   `matie_initialize_x` with the profile, framework ID, access result, concise
   rationale and previously captured original-post IDs. `everyday-local` is the
   neutral fallback when no preference is supported. Other lenses are
   `curious-local`, `craft-curious` and `shared-table`; none assigns a profession
   or claims the owner already has those interests. This records the starting
   framework without creating confirmed or tentative personal memories from
   its questions. For a changed reading of an existing account, supply its current
   `version`. Identical retries are idempotent. Unavailable setup is provisional:
   when the owner resumes and the source becomes readable, capture originals,
   then update the framework with that version. `TASTE_X_CHANGED` means read and
   reconcile current status, not overwrite it. Earlier readings remain in history.
   Available or partial setup closes initial account capture. A later failed
   reading does not reopen it; do not restart timeline collection.
6. Open **Taste → Learning from X**. Verify the framework, honest source-access
   state, captured post count and actual notes in the relevant cabinets. A
   provisional framework with inaccessible X is not a verified social import.
