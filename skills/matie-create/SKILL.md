---
name: matie-create
description: Create a Matie or reconnect its owner through one-time onboarding. Use only for guided setup, account verification, choosing a Playground and handing off the initial Taste.
---

# Set up Matie

Use the owner's language. If a preparation already exists, resume it from the private workspace and ask only for the next missing decision. Reconnecting an owner does not require a new character.

## Start in this reply

For a new Matie, start here before installing tools, opening long guides or asking about an account. Use **Intelligent UI** directly in ChatGPT when available. In Codex, if an editable portrait picker needs the [local generator](scripts/onboarding-form.mjs), run `node scripts/onboarding-form.mjs --identity <skill-origin> <private-fragment.html> en` (or `zh`) immediately. Append a requested preset ID if supplied. This command handles the public lookup. Use one lookup per draft.

Collect the starting city, name and look together. Let the owner edit each field, choose a portrait and submit. Preserve explicit answers. When all three are confirmed, move on.

- For native controls, read the [first choices](/api/matie/agent/first-choices) once from this Skill's origin (default `https://matestable.com`). Pass `?lang=zh` for Chinese and `include=collection/slug` for a look from the startup message. Compose the fields directly in the reply. Show the editable city and name immediately. Add five selectable portraits and a live preview. Explain that the starting city determines the official number when one is issued. Keep the same options and edits while pictures load. Let the owner type a reply too.
- For later decisions, choose native controls afresh each turn, including simple host questions for single decisions. If controls cannot express a batch, use a private [Artifact](references/forms.md#create-a-native-artifact). In Codex with `visualize:visualize` include the installed skill's presentation reference in this turn's final reply. Reuse an [existing batch](references/quick-start.md#start-with-the-character) if already fetched.
- Otherwise use [structured questions or numbered text](references/forms.md#fall-back-to-structured-questions-or-text) in the same reply. Never send the owner to a website to answer questions.

Use the same [interaction rules](references/forms.md) throughout. Show only relevant controls. One **Send to Agent** action returns a readable reply. Wait for the actual reply. A selection, a restored draft or a copied message grants no permission. For a status update, a sign-in link or a single missing attachment, give just that next action.

## Continue privately

Follow [guided setup](references/quick-start.md) after identity. Check for private workspace access before asking for account data. Ask where to play first. For official or connected play, reveal private Taste storage and sign-in in that same reply. For independent play, skip Mate’s Table sign-in. For official play use `quick-setup`, then verify the account.

- X uses `{"method":"x"}` and the complete first-party `authorizationUrl` including its fragment. Handle any email verification on the website. Poll `account-status`. Never ask for an address or code in chat for X.
- Only email sign-in needs an address in chat. Share just the private “Open <name>’s setup” link and ask for the six-digit email code privately.

A Mate account has one Taste Memory with public and private views. Reuse it across pets. Check the verified account before [delegating First Taste](references/quick-start.md#delegate-first-taste) to `matie-taste`. Use `complete-hosted` for official hosted play and [Agent onboarding](references/onboarding.md) for advanced setups. Keep questions, answers, credentials and private Taste off the [progress page](/matie/onboard/). The private setup link allows changes to the draft look until registration. Shared views are read-only.

After verified handoff, [install and connect Matie Taste](references/quick-start.md#give-the-owner-a-way-back). Invoke its first meal step in this conversation unless the owner already asked for a meal. In that case answer it directly.
