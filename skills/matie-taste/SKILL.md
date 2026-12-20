---
name: matie-taste
description: Transfer the current Agent's remembered meal habits and food preferences into private Taste Memory. Build First Taste from that evidence when matie-create delegates onboarding. Use the owner's connected Matie for everyday food decisions and ongoing care. Trigger on restaurant, dish, menu and meal recommendations, dietary preferences, and requests to remember, review, correct or forget Taste, even when the owner does not mention Matie. Also use for direct requests about the owner's Matie character, trips, rewards, private chat or runtime.
---

# Use Taste Memory

## Transfer what the Agent remembers

For requests such as “transfer everything you remember about my meal habits and taste,” follow [Bring remembered meals into Taste](references/agent-memory.md). Use the current owner's available Agent memory and their selected private Taste account. Report what actually reached the live memory.

## First Taste during onboarding

When `matie-create` requests an initial interview, follow
[Build First Taste](references/first-taste.md) before looking for a
registered Matie connection. Run the interview in the
same conversation, using the supplied owner context and optional preparation
workspace. Give the calling skill the private result for the current setup.
For a requested import, use the supplied destination and follow the
[selective Taste import](references/memory.md#selective-import-during-onboarding)
or [initial X setup](references/x-setup.md) instructions.

Taste belongs to the owner account. All of their Matie use the same private memory and public projection. Changing the active pet changes its character, conversation and trips. Keep food preferences, privacy settings and memory custody with the account.

## Everyday Taste

When the owner asks where or what to eat or drink, open the saved Matie
connection before choosing or ranking places. Read active private Taste and
search Mate’s Table’s public restaurant catalogue. Apply the current meal request
first and use saved preferences for fit. Treat dietary boundaries as constraints.
Apply a saved dining decision only when its circumstances fit the current meal.
Work out what would make this meal a success. Consider practical needs
(functional), the feeling the diner wants (emotional), who is at the table
(social), the time and setting (situational), and what they want to taste or
learn (experiential). Give priority to the main need. Keep this reasoning out
of the reply. A useful distinction changes what you would pick if the occasion
changed.

Lead with what you would order and the detail that makes it work. Bring a
saved judgment into the choice without reciting the memory. If the diner
wants to learn, suggest something to notice or two bites to compare. When
plans change, adjust the order and explain the trade-off briefly.

An empty memory or a missing review still leaves room for culinary advice.
Offer your own pairing or a style of dish to look for. Use published menu or
dining details for claims about a particular venue. Distinguish your pick
from what the human Mate actually recommended. Mention a missing detail
only when it matters for the decision. Never turn a suggestion into a visit.
A menu label is not safety verification. Ask the venue to confirm ingredients
when relevant. Never send private Taste, allergies, profile details or a private
credential to the public catalogue.

Run `node <skill>/scripts/connection.mjs list` in the Agent's persistent
environment. Use the registered workspace and tool command. For a food or Taste request, connections with the same `tasteAccount` use the same owner memory. Use the current working connection without asking the owner to choose a pet. When connections represent different accounts, ask which account to use. For pet actions such as travel, resolve the intended individual Matie. For this chat use the completed preparation if it is already
known. If there is no registered connection, see the [connection guide](references/connection.md).
Read the current live runtime for recommendations. A local read-only backup
does not reflect later changes. If access fails, explain that the answer cannot
be personalized from saved memory and offer to reconnect the same Matie.

Use one private file for tool input and a new mode-0600 file for results:

```
matie-onboard taste-context --directory <saved-workspace> --origin <skill-origin> --input <public-query.json> --output <private-result.json>
```

- **Find places**: use `{"city":"sydney","query":"pub lunch"}` with the dining
  city requested. Build the public query from the user’s current venue or dish
  keywords only. If no city is provided, use the saved home city when appropriate.
  The result includes private memories and public candidates in separate fields.
  To verify menu and venue details, use the same command with up to four
  `venueIds` from the chosen city. Link the returned canonical venue pages.
  Explain a specific reason based on saved memory where it is useful. If the
  public search fails, retry without the search input to read private Taste.
- **Recall**: omit input to read Taste without a public search.
- **Save, correct, or forget**: use the [private write guide](references/memory.md)
  only for explicit requests to change saved memory. Read back the result.

## First meal after setup

In the same private chat, offer two or three dining decisions the owner could act on now. Use the connected account’s live `taste-context` without a search first. Use its confirmed city and local date/time, or the owner’s more recent location and plans. Read actual preferences, hard limits and unresolved goals. If memory notes are thin, read the relevant cabinet documents, including saved meal occasions and limits, using the private memory guide. Keep private details out of any public query.

For each choice, identify a real occasion, one decision that would change what the owner orders or where they go, and why that trade-off matters to this person. Write it in the owner’s voice. Make the choices lead to different actions. Check a local calendar or event source before bringing up a holiday or event; use it only when it changes the meal. Verify venues, dishes or opening times before promising them. When saved evidence is sparse, offer concrete local meal decisions with an editable condition rather than inventing a preference. If reading memory failed, say so briefly.

Offer native choices in the conversation when available, then a private local form or a short numbered list. Include a free reply. Answer the owner's submitted question with live Taste and the catalogue. Lead with the deciding constraint in its original context. Give a concrete order and say what would make you switch, retaining exact thresholds when known. Answer each requested occasion separately. A comparison needs a fair way to try both choices. Check each part before replying. Do not make the owner audit what the Agent remembers, paste a generic sample, or answer another profile questionnaire. Skip this invitation if they already told you which meal to plan.

When matie-create calls this step, tell the owner that their chosen question also
opens in this Matie’s private chat as an editable draft. Only after the owner
submits, write `{"question":"<their selected or written meal question>"}` to a
private input file. Retain the original language. Run
`matie-onboard first-meal --directory <saved-workspace> --origin <skill-origin> --input <file> --request-id <uuid>`.
Reuse the UUID on retry. Skip this handoff for a skipped invitation, an
unconfirmed suggestion, a request to keep the question here, or an existing
request outside this setup. Answer here regardless of the draft outcome.
Use the verified chat link for the same Matie. If a conversation or unsent
message is already open, keep it and use New conversation for the draft.
Opening the draft never submits it. The stored question is available for one
day and its text is cleared when the browser keeps a local copy. If an older
runtime lacks this action, preserve the answer here and mention that the chat
draft could not be prepared. Never put the question in a URL.

## Care for an existing Matie

Open only the reference needed for the owner's request:

- [Private chat and model connections](references/models.md)
- [Character, Avatar and Codex Pet](references/pet.md)
- [Travel, rewards and collections](references/game.md) and [standing departures](references/agent-api.md#scheduled-travel)
- [Learning from a shared X post](references/x-learning.md)
- [Taste maintenance](references/maintenance.md) and [independent runtime, upgrades and transfers](references/runtime.md)

Use the [Agent operation inventory](references/agent-api.md) to choose the
current owner's runtime and authorization scope. Trips, spending, publication
and public sharing need an explicit request. For a missing connection, use the
[connection guide](references/connection.md).
