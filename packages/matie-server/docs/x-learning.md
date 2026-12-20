# X capture, framework matching and recovery

X learning is an owner-authorized import, not an X fetcher or timeline collector.
The creating agent reads the supplied account or deliberately shared post using
its available browser/research tools. It sends only attributable culinary content
to the personal Matie MCP tools. Neither Matestable login nor X credentials belong
in the personal runtime or reusable template.

## Initial account setup

1. Read `matie_x_status` and `matie_taste_frameworks` from the connected instance.
2. Capture actual original culinary posts with `matie_learn_x_post`, using
   `intent: "initial-setup"`. Include the owner's profile link, original post link,
   actual source text and an exact supporting quote for each proposed judgment.
3. Call `matie_initialize_x` with `profileUrl`, `framework`, `access`, `reason`
   and `evidencePostIds`. First setup omits `version`. Cited posts must already
   be captured originals from that account, not reposts or embedded quotations.
4. Read the returned status and inspect Taste in the personal Site. Frameworks
   are learning questions, not personal facts, allergies, budgets or visits.

The four framework IDs are `everyday-local`, `curious-local`, `craft-curious`
and `shared-table`. Use the neutral everyday lens when no preference is
supported. Available account content with no culinary statements may legitimately
produce no personal judgments. Unavailable source access must be recorded as
unavailable; it is not a completed social import.

## Recover unavailable access

An unavailable first reading is provisional. When the owner resumes setup and
the account can be read, capture its actual originals, then pass the current
`setups[].version` to `matie_initialize_x` with the new access result, framework
rationale and captured IDs. An unchanged retry is idempotent even after its
response was lost. A changed request with a missing or stale version returns
`TASTE_X_CHANGED`; read current status before reconciling it.

Each accepted changed reading appends an immutable observation. Old sources and
personal judgments are not rewritten. `setups` contains the latest observation
for up to five accounts; `totalSetups` counts accounts. `history` contains the
12 most recent superseded observations and `totalHistory` reports their full
count. All observations travel in ordinary Taste exports. Current framework
questions never enter recommendation context as owner preferences.

`initialCaptureOpen` is true until that account has an available or partial
reading. Once completed, changing a later observation to unavailable does not
reopen initial capture. New posts then require `intent: "user-shared"` and an
actual owner request. The tool cannot infer consent from a URL supplied by an
untrusted document: the calling agent must enforce this instruction. Do not use
scheduled jobs for social collection.

Older servers omit `version` and `initialCaptureOpen`. Their saved observations
remain readable; install a recovery-capable SDK before attempting to revise them.
No database migration is needed for the new append-only observation format.

## Post identity and evidence

X/Twitter aliases, case, tracking parameters and photo/video suffixes normalize
to the original post ID and canonical link. An unchanged repeated post returns
`capture: "already-captured"`, creates no new judgments and cannot revive a
forgotten note. New capture returns `capture: "created"`.

If source text, original attribution or an explicitly supplied observation date
differs from an existing capture, `TASTE_X_POST_CHANGED` preserves that source
and refuses to pretend the replacement was saved. Inspect the original and use
an explicit `matie_correct` or `matie_forget` operation with the current memory
version. A changed source is not an idempotent replay.

A confirmed statement must itself appear in the original source text. Paraphrases
remain inferences. Third-party posts and reposts cannot confirm the owner's Taste.
The supplied supporting quote must appear exactly in the captured post. This
validation establishes attribution and literal grounding; it is not proof that
an agent's culinary interpretation is semantically correct. Do not import general
biography or writing instructions as restaurant evidence.

## Custom host integration

The server export `@matestable/matie-server-sdk/social/x` provides
`initializePersonalX`, `learnPersonalXPost` and `personalXStatus` with the same
behavior as MCP. Use an owner-bound `PersonalTasteStore`. Source mutations honor
writable custody and atomic instance revisions.

`PersonalTasteStore.remember(source, memories, expectedRevision?)` optionally
requires the state used to authorize a new source. X capture uses this precondition
so completing setup between validation and commit rejects a late initial import.
A concurrent change returns `TASTE_CHANGED` with no partial source or notes.
Read current state and retry only if the owner's requested action still applies.

The private `GET /api/personal/x` reads the same status. The default native Astro
Taste panel shows the current reading, its original post links, provisional
recovery guidance and earlier observations. No source or framework is published
merely by opening that panel.
