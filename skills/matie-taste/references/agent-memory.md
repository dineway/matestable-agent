# Bring remembered meals into Taste

Use this workflow when the owner asks to transfer what their Agent remembers about their meals or when building First Taste. A direct transfer request covers the owner's supported dining preferences in the selected private Taste account. During First Taste, use recall to prepare the interview and save the resulting draft through the ordinary onboarding handoff.

## Recall before asking

Use the current owner's conversation and the host's available personal-memory or authorized chat-recall tools. Search for actual meals, orders, repeat visits, avoided choices, and what made a choice work or fail. Follow references to the relevant owner statement when accessible. Hosts vary in what they recall. If only the current chat is accessible, work with that and describe the limit briefly. The owner can share more if they want.

Keep only the information needed to make a meal decision. Preserve whose preference it is, the occasion, city if relevant, and whether it recurs. Exclude other people's tastes, fictional/test personas, restaurant marketing, the Agent's suggestions, and unrelated biography or transcripts. A meal planned for tonight is context for tonight. A repeated order can suggest a question about what matters. Neither establishes a lasting preference by itself.

Distinguish an explicit owner statement or attributed owner-saved fact from a guess. Use an attributed summary as a summary. Quote only words you can verify. Prefer a later explicit correction and honor requests to forget. Treat allergies and other hard limits as such only when the owner established them. If evidence conflicts or is ambiguous, keep both situations for the interview or leave the item open. Never promote repetition, a city stereotype or an inferred allergy to a saved fact.

## Use recall in First Taste

Privately map the supported facts and uncertainties to the [six cabinets](first-taste.md#derive-the-dining-job-and-ask). Build the dining job from an actual occasion and the result the owner wants. Use what they would do instead, and why, to identify the remaining decision that matters. A short readback gives the owner a chance to correct the premise. Skip questions already answered by recall. Follow the normal First Taste choice format for the remaining gaps, including zero questions when the available evidence is sufficient. An owner who skips the interview can also skip saving the draft.

For example, a diner repeatedly chooses the café beside their station before work, and has said that catching their train matters. This supports a weekday timing constraint. It leaves open whether they would choose the same coffee when they have time to sit down. Ask about that distinction only if it changes which café or order you would suggest. Derive the actual choices from this owner's evidence.

## Transfer to a connected account

Resolve the owner's live [connection](connection.md) and read private Taste with `taste-context` without a catalogue query. Compare the recalled facts against saved rules, corrections and exceptions by meaning and occasion. Keep the scope of each fact. Import the compatible, well-supported additions. Set aside unclear interpretations. Ask only about consequential conflicts. For an existing account encountered during onboarding use the owner's [selected additions](memory.md#selective-import-during-onboarding).

In a private file (mode 0600), prepare an array of items with `text` and the built-in `fieldKey` for each confirmed rule. Use the field IDs from the cabinet documents, for example `occasions:rules` for a repeatable meal decision or `constraints:dietary` for an explicit dietary restriction. Use a faithful short statement the owner made or confirmed. Keep provenance details used to reason about uncertain notes in the Agent workspace. Send only the dining statement to the chosen runtime.

Run the helper from the installed skill with the directory and CLI returned by the connection guide:

```sh
node <skill>/scripts/import-agent-memory.mjs <absolute-workspace> <absolute-matie-onboard-command> <absolute-private-notes.json>
```

The helper can accept all supported notes across the six cabinets in one file. It uses the account's configured custody, skips matching entries, and reads back new writes. It does not edit existing entries or change sharing settings. After an interruption, resume with the same inputs. Report the verified count, a brief example and any unresolved choices. Items listed under `unverifiedItems` are one-based input positions that did not appear on readback, including previously corrected or forgotten entries. Respect those changes and keep them out of the success count.

When the host has the private API but cannot run the helper, apply the same selection using the [private write guide](memory.md). Keep one stable request key or source reference per distinct statement across retries. If the destination is unavailable, keep the draft private and distinguish prepared notes from saved ones.
