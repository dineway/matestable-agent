---
name: matie-create
description: Create a Matie in the current conversation, connect or resume an existing one, and arrange the chosen Playground. Use for one-time onboarding. Matie Taste handles meals and ongoing preferences.
---

# Create Matie in this conversation

**Use a network-enabled workspace to read the complete official Matie form as a file.** In ChatGPT, use Work for the first avatar picker and every **Show 5 more** (换一批) when available. Reuse the complete file if you already have it for this request.

Stay in the owner's language. Keep their answers and continue from the first missing decision. The Skill creates Matie here. The [status page](/matie/onboard/) only shows progress and verified entrances. Never ask someone to finish setup, repeat answers or press a creation button on a website. Account authorization may open a provider. Never ask for an upload, a package, a terminal command or a model key.

## Keep each decision interactive

After **Send to Agent**, a typed answer or a return to this chat, show the next missing choice as actual controls in the same reply. This applies to the Playground, sign-in, Taste storage, profile, existing Matie, First Taste, approvals and first meal. A short answer resolves the previous choice. It does not request a switch to text menus.

1. Prefer the host's native choices or **Intelligent UI**. Use buttons or radio groups for one choice, checkboxes for several and a text field for a custom answer. Show only relevant follow-ups and one submit action. Do not preselect decisions or consent.
2. If native controls cannot do this, use the private inline **Visualizer** or Artifact that displayed the portraits. Use the [form stages](references/forms.md#forms-by-stage) in the current chat. A host without an interpreter can build the controls directly. Check that the reply has clickable choices before sending it.
3. If neither works, use a structured question tool. Only a text-only host should explain the limitation and offer a short text alternative. Never require someone to combine letters and numbers. Accept a written answer at any time. A receipt, a direct meal answer or a secure authorization link needs no extra menu.

## First reply and avatar refreshes

Load only five original portraits. Keep image data in the private form.

### Official looks for this reply

For the hosted Skill, read the raw Markdown from the exact public `/skills/matie-create/` URL for this turn. Keep `lang`, `include` or `exclude` intact. Extract the final fenced HTML block programmatically. Never transcribe the image bytes or fetch a second batch for a complete response.

Check that each of the five labeled choices has a decodable `data:image/webp;base64,` image. A web preview can omit the images. If you only see names or IDs, the file is truncated or DNS fails, retry the current request once in a network-enabled workspace.

If ChatGPT needs a new turn to access Work, offer **Retry in Work** (在 Work 中重试) immediately. Start its message in the owner's language with “In a network-enabled Work workspace, fetch the complete raw official Matie form file at” followed by this turn's public URL. Ask to show the five original WebPs inline. Keep draft edits separate. Skip a generic retry in the same unavailable workspace.

### Show the form in chat

Show one private form with an editable name, starting city, selected portrait preview and five **visible pictures** with their names. Use Matie for a missing name. Leave an unknown city blank. Hide any estimate hint on edit.

Use **Intelligent UI** when its image controls can display all five embedded WebPs. Otherwise display the complete form as a private inline HTML visualization in this chat. In ChatGPT, use the visualization tool with the extracted form or the [local generator](scripts/onboarding-form.mjs). Never show code, preset IDs, Portrait buttons, image links, a separate gallery or invented artwork.

Put **Show 5 more** (换一批) beside **Choose a look**. Start each refresh or retry message with the complete file request so the next turn knows to use the network-enabled workspace. Request [one fresh set](references/forms.md#browse-official-looks), excluding the five visible preset IDs. Do not preload, cycle or shuffle the same looks. A refresh never advances setup. Only **Send to Agent** submits.

When the host opens a new reply, prefill the name and city locally from the draft the owner shared in this chat. Escape quoted edits as literal HTML attribute values, including empty fields. Never include draft values in web requests. Keep the old form available until the new pictures are ready. Leave the new row unselected.

If no network-enabled workspace is available or the retry fails, explain the limitation and keep the draft and any previous pictures. Offer **Retry official looks** when access returns. Use [structured questions or numbered text](references/forms.md#fall-back-to-structured-questions-or-text) only if needed. Accept typed answers. Collapse a submitted form to an editable summary.

### Retrieve official looks

For an installed Skill or a guide without an attached form, use the same network-enabled workspace to read [first choices](https://matestable.com/api/matie/agent/first-choices) as a complete JSON file. The generator does this lookup for you. Bind each avatar's `imageData` directly as a `data:image/webp;base64,` URL. Do not fetch `image` or resize the pictures. Use `lang=zh` for Chinese and `include=collection/slug` for a requested look. On refresh send `exclude` instead of `include`, with just the five current IDs separated by commas. Send no owner data. If the lookup fails, use the [hosted Skill](https://matestable.com/skills/matie-create/) with the same parameters for the single retry, then [the labeled backup and retry](references/forms.md#when-the-official-lookup-fails).

## Next decisions

1. After the name, city and look, show **where to play** as three clickable options before asking about food. Offer **Mate’s Table**, **my Playground connected to Mate’s Table** and **my independent Playground**. Explain what each choice keeps. In independent mode the owner's site holds both game and Taste. Remove all account, storage, email and verification fields and values. No official number. For either official path reveal two unselected radio groups for Taste storage (Mate’s Table or my own site) and sign-in (email code or X). If the host needs another turn, render those groups after the destination is chosen. If it is already known, start with those groups. See [guided setup](references/quick-start.md).
2. Check the selected destination before asking about food. For a Mate account, verify the owner and check for an existing Matie and Taste. For X, send only the first-party authorization link and check the result. For email, use the private progress link and six-digit code in this chat. Never collect account details without a secure connection. For independent play, check for private deployment or an existing owner connection. If neither is available, explain that meals work here and [how to resume deployment](references/independent-setup.md#continue-from-chatgpt). Offer to skip private questions.
3. Invoke [Matie Taste](../matie-taste/SKILL.md) for First Taste here if needed. With permission, use remembered meal context. In one group ask up to three questions that would change the decision. Give each question three concrete alternatives and a fourth write-in choice. Leave answers unselected, allow a skip and preserve the full meaning of each selection. Leave unsupported facts empty.
4. Create the companion from the submitted choices [in chat](references/quick-start.md#keep-the-confirmed-matie). For the first meal, answer an existing request directly. Otherwise offer two or three clickable meal questions and a write-in here. For an unnamed meal comparison, stick to the choices supplied. Omit venue cards and unrelated photos. Preserve the confirmed identity, chosen mode and approved Taste privately. Never install or run an SDK for this conversation.
5. [Connect the chosen Playground](references/onboarding.md) from the saved result. Only a separate deployment uses the starter and its SDK dependencies. For a new independent Playground in ChatGPT, use ChatGPT Sites when available and keep the Site owner-only. Reuse the existing Site after any interruption. Verify the destination, owner and actual saved answers before showing a working Playground link. If a host cannot connect or deploy, describe what is usable in this chat and precisely what remains pending. Keep the same run for the next capable Agent. Never claim an unverified save, installation or deployment.

## When another Agent handles deployment

Keep the record internal. Never display a JSON configuration, a download or a copy button for moving answers. The deployment Agent reads the authorized private conversation directly. Show only the confirmed choices, current progress and next action.

If a web host cannot resolve relative references, open the applicable guide directly. Use [First Taste](https://matestable.com/skills/matie-taste/references/first-taste.md) for the interview, [account connection](https://matestable.com/skills/matie-create/references/onboarding.md) for official play or [private deployment](https://matestable.com/skills/matie-create/references/independent-setup.md) for independent play. Fetch only what the current decision needs.
