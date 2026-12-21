---
name: matie-create
description: Create a Matie in the current conversation, connect or resume an existing one, and arrange the chosen Playground. Use for one-time onboarding. Matie Taste handles meals and ongoing preferences.
---

# Create Matie in this conversation

Stay in the owner's language. Keep their answers and continue from the first missing decision. The Skill creates Matie here. The [status page](/matie/onboard/) only shows progress and verified entrances. Never ask someone to finish setup, repeat answers or press a creation button on a website. Account authorization may open a provider. Never ask for an upload, a package, a terminal command or a model key.

## First reply

Use **Official looks for this reply** below when present. The hosted Skill has already fetched them. Start with the first set immediately, without a second lookup. If no sets are attached, fetch [first choices](https://matestable.com/api/matie/agent/first-choices?batches=4) from the Agent workspace. Add `&lang=zh` for Chinese and `&include=collection/slug` for a requested look. Send no owner data. If direct access fails, try the [hosted Skill](https://matestable.com/skills/matie-create/) once. Only if unavailable, use [the labeled backup and retry](references/forms.md#when-the-official-lookup-fails).

Show one **Intelligent UI** form in chat. Keep the name and starting city editable, with the selected portrait above. Use Matie for a missing name. Label a city estimate and leave an unknown city blank. The starting city determines any official number.

Show five looks in the order supplied. Put a **Show 5 more** button (换一批 in Chinese) beside **Choose a look**. Each click replaces all five with the next set in the same form. The API calls the first set `options` and later sets `moreOptions`. Keep the name, city and selected preview until the owner chooses another look. Never submit, advance setup or reshuffle the same five on a swap. Offer the previous set and [fetch more](references/forms.md#browse-official-looks) when needed. Use only returned portraits. Keep their names usable if pictures fail.

Include one ordinary chat sentence with the same five opening names. Accept a name, city and look together, or “Show 5 more” by itself to browse in chat. Never tell the owner to find a form above.

Use native controls for each decision. When needed use the [local generator](scripts/onboarding-form.mjs) in a private in-chat Artifact, or [structured questions or numbered text](references/forms.md#fall-back-to-structured-questions-or-text) in this conversation. Wait for **Send to Agent** or a typed answer. Collapse submitted choices to an editable summary. Treat a repeated reply as a retry.

## Next decisions

1. Ask **where to play** before asking about food. Offer **Mate’s Table**, **my Playground connected to Mate’s Table** and **my independent Playground**. Explain what each choice keeps. In independent mode the owner's site holds both game and Taste. Remove all account, storage, email and verification fields and values. No official number. For the other choices, show storage and sign-in only for the chosen path. See [guided setup](references/quick-start.md).
2. Check the selected destination before asking about food. For a Mate account, verify the owner and check for an existing Matie and Taste. For X, send only the first-party authorization link and check the result. For email, use the private progress link and six-digit code in this chat. Never collect account details without a secure connection. For independent play, check for private deployment or an existing owner connection. If neither is available, explain that meals work here and [how to resume deployment](references/independent-setup.md#continue-from-chatgpt). Offer to skip private questions.
3. Invoke [Matie Taste](../matie-taste/SKILL.md) for First Taste here if needed. With permission, use remembered meal context. In one group ask up to three questions that would change the decision. Give each question three concrete alternatives and a fourth write-in choice. Leave answers unselected, allow a skip and preserve the full meaning of each selection. Leave unsupported facts empty.
4. Create the companion from the submitted choices [in chat](references/quick-start.md#keep-the-confirmed-matie). Use it for the first meal in this same conversation. For an unnamed meal comparison, stick to the choices supplied. Omit venue cards and unrelated photos. Preserve the confirmed identity, chosen mode and approved Taste privately. Never install or run an SDK for this conversation.
5. [Connect the chosen Playground](references/onboarding.md) from the saved result. Only a separate deployment uses the starter and its SDK dependencies. For a new independent Playground in ChatGPT, use ChatGPT Sites when available and keep the Site owner-only. Reuse the existing Site after any interruption. Verify the destination, owner and actual saved answers before showing a working Playground link. If a host cannot connect or deploy, describe what is usable in this chat and precisely what remains pending. Keep the same run for the next capable Agent. Never claim an unverified save, installation or deployment.

## When another Agent handles deployment

Keep the record internal. Never display a JSON configuration, a download or a copy button for moving answers. The deployment Agent reads the authorized private conversation directly. Show only the confirmed choices, current progress and next action.

If a web host cannot resolve relative references, open the applicable guide directly. Use [First Taste](https://matestable.com/skills/matie-taste/references/first-taste.md) for the interview, [account connection](https://matestable.com/skills/matie-create/references/onboarding.md) for official play or [private deployment](https://matestable.com/skills/matie-create/references/independent-setup.md) for independent play. Fetch only what the current decision needs.
