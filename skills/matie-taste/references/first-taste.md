# Build First Taste

Use this mode when `matie-create` delegates the initial Taste interview. Take
the confirmed Matie name, dining city, and available owner-approved evidence
from the caller. Keep the interview in the same Agent conversation. For Mate
accounts, the caller checks the verified account for existing Taste and pets
before requesting this interview. Standalone setup can start here without an
account. Neither path needs a daily connection yet. Use an existing Taste
preparation only when the caller supplies it for this owner.

## Derive the dining job and ask

Use the given city as the setting. Preserve the original city or occasion of a recalled rule. Test whether it carries over only when that would change the recommendation. If the owner wants to explore a different
city, use it for this interview and preserve the Matie's creation city.

Before the first question, [recall what this Agent already knows about the owner's meals](agent-memory.md#recall-before-asking). Use the host's available memory even when the caller supplied only the city. Respect an owner's choice to start fresh. Use the owner's answers,
selected memories from their own active Taste, and original culinary posts
from an X profile or links they chose to share for this purpose. Read the
actual post and author when available. An X sign-in is account verification
only. A bio, like, repost or inaccessible post cannot establish a preference.
Where the owner explicitly says what they value, keep that judgment in its
original situation. When X evidence needs interpretation, offer that reading
in the brief readback or leave it open. Use the [X setup guide](x-setup.md)
for an authorized import on a personal runtime. For ordinary guided setup,
include supported meal habits in the draft alongside the new answers. Use exact owner wording for quotes in `taste.evidence`. Attribute a recalled summary in the private readback and give the owner a chance to correct it. Keep uncertain readings out of saved statements.

Build a provisional dining job before drafting questions. Work from one
actual moment when the owner needs to choose a meal. Note the trigger and
situation, what progress the owner wants to make, what would tell them the
meal worked, what they would choose today, and what might make them switch.
Distinguish the main outcome, secondary benefits and hard constraints.
Functional, emotional, social, contextual and experiential jobs are lenses
for reasoning from the evidence. Use the lenses that matter to that choice.

Before drafting questions, privately derive candidate entries for all six
cabinets. For each candidate, record the owner's evidence, the situation
it applies to, and how it would change the recommendation. Reuse directly
supported judgments. Distinguish confirmed facts from inferences and leave
unsupported cabinets empty. Local dishes, neighbourhoods and habits make
realistic alternatives. When only the city is known, offer a clearly
hypothetical local moment the owner can replace or skip. A city or a
persona supplies context. A user's own evidence supplies their preferences.

For each candidate question, decide which recommendation, constraint or
thing to explore would change under each plausible answer. Drop questions
whose answers are supported already or would make the same recommendation.
To test a suspected deciding factor, keep price, timing, company and the
rest of the meal steady where relevant. Change one detail and ask whether
the owner would still pick it, switch, or choose differently in a named
situation. Scope a proposed hard limit to the current meal unless the owner
says it recurs. Keep unknowns open.

Draft each question and its suggested answers from the selected moment,
current evidence and unresolved decision. Generate a fresh batch on every
round. Ask up to three consequential questions together in one
form, starting at Q1. Prefer one meal and its deciding condition. Move optional exploration to the first meal when it cannot affect this choice. Keep answered items in editable rows near their follow-ups. Keep the send and skip actions within reach. Give each question three
plausible suggested answers that would lead to different decisions, plus a
fourth write-in choice. Leave all answers optional and unselected. Reveal
the text field only for the write-in choice. If there is only one
consequential gap, ask that question. If there are none, summarize what you
learned and continue.

Compose the question beside its choices using the conversation's own interactive controls, including Intelligent UI when available. Keep the current meal or the short attributed readback above the questions. When a trade-off is hard to see, write one short consequence for each suggestion explaining what you would change in the recommendation. Show only the selected consequence, in place, as the owner tries alternatives. A consequence is the Agent’s prediction. Never save it as evidence or include it in the submitted answer.

Use the caller's [form workflow](https://matestable.com/skills/matie-create/references/forms.md) throughout. For local HTML pass `stage: "first-taste"`, `lang`, a short `title`, optional `summary` lines and `questions`. Give each question a `label` and three `options`, each with a `label` and optional `detail` for its consequence. The renderer numbers questions, adds the fourth write-in and allows a skip. Do not pass a default selection. If no questions remain, continue directly.

When a follow-up applies to just one suggestion, show it only while that answer is selected. For local HTML, a question can have `"when":{"field":"q1","value":"2"}` for the second suggestion in the first question. Field IDs and values count from one in the original batch. Keep question numbers stable when a branch closes. Alternatives for the same position may share a number. Return only visible answers. Preserve a hidden choice locally if the owner switches back, and exclude it from the reply, reasoning and memory while hidden. On hosts without conditional controls, defer that question until the answer is known.

Render the suggested answers as single choices, with the write-in field
hidden until selected. Keep earlier edits when another answer changes.
Allow clearing one answer without losing the others. Use one submit action and a readable chat reply.
If only structured questions or text are available, keep choices A–C and
write-in D. Ask for text only when the owner chooses to write it. The owner
can leave a question unanswered or skip the round.

After each answer batch, briefly summarize what you learned in the Agent
conversation.
Include what the owner has established about their dining decision, any
boundaries that apply, and what they want to explore. Update the draft from
corrections and keep only unknowns that could change the next recommendation.
Use the selected and written answers as given. Ask for clarification only
when an interpretation remains uncertain and could change a recommendation.

Work through the same evidence-to-fields sequence used for Venue enrichment:

1. **Evidence.** Keep the owner's relevant culinary phrases verbatim in
   `taste.evidence` for the confirmed memories those phrases support. A dish,
   place or cuisine name only establishes a reference. Keep aspirations as
   goals. Leave out biography, unrelated
   chat, one-time limits and unconfirmed interpretations.
2. **Dining decision.** From those answers, identify the primary reason the
   meal works, the circumstances and the test for success. Keep an
   owner-supported secondary reason if it could change the choice. Consider
   functional, emotional, social, contextual and experiential aspects as
   needed. Test a concrete differentiator by holding the rest of the meal
   steady and considering one plausible alternative. If both versions work,
   retain the circumstances in which each works. Leave missing evidence open.
3. **Save supported fields.** Summarize what the owner stated or confirmed.
   Save those answers and any interpretations the owner has confirmed. Write
   the applicable fields and leave the rest empty. A confirmed learning
   goal is a goal, even when the owner has no experience of the thing
   they want to learn.

| Confirmed evidence | Taste cabinet | How to save it |
| --- | --- | --- |
| An outcome that makes a repeatable meal work | Dining Occasions | A repeatable situation and concrete decision rule in `taste.occasions`. |
| A sensory detail or technique that changes a repeat order | Flavour & Texture and Ingredients & Techniques | The confirmed flavour or texture judgment in `taste.flavours`, and what the diner understands about an ingredient or method in `taste.craft`. |
| A comparison the owner wants to explore | Explore Next | A comparison or detail the diner wants to learn about in `taste.exploreNext`. |
| A choice between comparable local options | Cuisines & Drinks | The confirmed choice in `taste.cuisinesAndDrinks` with `field` set to `cuisines:cuisines`, `cuisines:dishes`, `cuisines:coffee`, `cuisines:drinks` or `cuisines:pairings`. |
| A condition that rules a recommendation out | Your Boundaries | The owner's dietary wording in `taste.boundaries`. Use `taste.limits` for other confirmed recurring limits, preserving the situation and any explicit amount, currency or duration. Keep one-time limits with that meal. |

Keep budgets, allergies, exact personal locations and biography out of culinary
judgments and learning goals. A hard limit still applies whichever preference
wins. A recipe or restaurant claim requires its own evidence.

## Deliver the result to onboarding

For guided setup, return a private `taste` object to the calling skill.
Use the properties in the table above under that object, without the
`taste.` prefix. Arrays hold up to four entries each, except `evidence`
(up to five) and `limits` (up to three). Each entry is at most 500
characters. `cuisinesAndDrinks` entries are objects with `field` and `text`.
`boundaries` is a string up to 1,000 characters. Use `{}` if the owner skips
or no memory is supported. The caller passes it unchanged to `first-taste` for a connected setup or `quick-setup` for standalone play. Both write to the private preparation.

For a transfer larger than the First Taste object, use all relevant evidence to choose the questions. Return the remaining approved entries privately to the caller. Once the preparation exists, save those entries with the local write below before transfer, using a stable reference per entry. Repeating `first-taste` uses the same source reference and cannot append another batch. Never mark overflow entries as imported until read back.

For additional entries, reuse the same writable preparation. Read existing Taste
with `matie-onboard request --directory <workspace> --path 'taste/document?cabinet=<cabinet>'`.
Write through `request --path taste/remember --input <private-input.json>`.
Use the personal API input shape below. Replace the placeholder values with
the owner's evidence and the corresponding field. Reuse a stable source
reference for this capture and read back affected cabinets before another
write. Read the [Agent API reference](agent-api.md) for the supported fields.

```json
{
  "source": {
    "reference": "owner:setup",
    "kind": "owner",
    "title": "First Taste",
    "text": "<owner's evidence>",
    "direct": true
  },
  "memories": [
    {
      "text": "<confirmed judgment>",
      "category": "Food & flavour",
      "fieldKey": "flavour:judgments",
      "basis": "statement"
    }
  ]
}
```

Keep draft objects and CLI inputs and replies in the private workspace. Tell
the owner in the conversation what was learned. Return to the calling skill
once the draft is ready, the preparation is verified, or the owner skips.
