---
name: matie-create
description: Create a Matie in the current conversation, connect or resume an existing one, and arrange the chosen Playground. Use for one-time onboarding. Matie Taste handles meals and ongoing preferences.
---

# Create Matie in this conversation

**Use a network-enabled workspace to read the complete official Matie form as a file.** In ChatGPT, use Work for the first avatar picker and every **Show 5 more** (换一批) when available. Reuse the complete file if you already have it for this request.

Stay in the owner's language. Keep their answers and continue from the first missing decision. The Skill creates Matie here. The [status page](/matie/onboard/) only shows progress and verified entrances. Never ask someone to finish setup, repeat answers or press a creation button on a website. Account authorization may open a provider. Never ask for an upload, a package, a terminal command or a model key.

## Keep each decision interactive

After **Send to Agent**, a typed answer or a return to this chat, show the next missing choice as actual controls in the same reply. This applies to the Playground, sign-in, Taste storage, profile, existing Matie, First Taste, approvals and first meal. A short answer resolves the previous choice. It does not request a switch to text menus.

After avatar selection, recap the name, city and look in text only. Never search for a replacement thumbnail or add decorative images. For both Mate’s Table modes, the next form has only the missing storage and sign-in groups. Keep them unselected unless the owner answered them explicitly.

1. Prefer the host's native choices or **Intelligent UI**. Use buttons or radio groups for one choice, checkboxes for several and a text field for a custom answer. Show only relevant follow-ups and one submit action. Do not preselect decisions or consent. Submit selected labels and write-ins verbatim. A description or inference is never an answer.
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

### Where to play

After the name, city and look, show these three clickable choices. If the owner already chose one, go straight to that branch. The choices below work even if a linked guide is unavailable.

- **Mate’s Table** keeps the game, trips and official city number.
- **My Playground connected to Mate’s Table** uses my own site with the same official game, trips and number.
- **My independent Playground** keeps game and Taste on my private site. No official number. Clear all account and storage fields. Check for an existing owner connection or private deployment support, then go to First Taste.

For either official path reveal exactly two unselected radio groups together, immediately or in the next reply. Ask only for missing answers. **Taste storage** offers Mate’s Table or my own site. **Sign-in** offers email code or X. Use the same sign-in for new and returning owners. Verification creates an account if needed. Never insert an account-type picker or preselect a deferral.

### Connect a Mate account

Check the [official cities](/api/matie/agent/cities?playground=official) and private connection capability before collecting an email. In ChatGPT use a network-enabled Work workspace to read [account setup](references/onboarding.md#connect-an-official-account) as a file. A web preview alone cannot authorize anyone.

If that guide cannot open, use the installed helper or [official helper](https://matestable.com/skills/matie-create/scripts/prepare-agent.mjs) in a private workspace with secure storage and authenticated HTTP. Keep one private directory and one run ID. Use `save` with the [confirmed record](references/quick-start.md#keep-the-confirmed-matie). Its fields are `format` (matie-agent/1), `runId` (UUID), `name`, `city` (city ID), `avatar` (full preset ID), `choice` (playground official or connected, custody hosted or independent) and `taste` (empty object until verified). Use `connect` with `method` set to `x` or `email`, including `email` only for the latter. Reuse the action ID on retry. For X send only the returned `authorizationUrl`. For email use the returned `privateBrowserUrl` and `verify-code` with the six digits in private chat. Check `account-status`, profile, roster and existing Taste before an interview. Never fabricate links or ask for passwords or tokens. If connection is unavailable, keep the draft, identify the missing capability and offer one actionable way to resume in a connected Agent. Do not loop on the failed guide.

### First Taste and the first meal

Invoke [Matie Taste](../matie-taste/SKILL.md) here if needed. With permission use remembered meal context. Ask up to three questions in one group, each with three specific unselected options and a write-in. Allow a skip. Keep the exact words and scope of each answer. For example, a flavour choice does not imply a texture preference. Leave unsupported facts empty.

Create the companion from the submitted choices [in chat](references/quick-start.md#keep-the-confirmed-matie). Keep the identity, mode and approved Taste private. Answer an existing meal request directly. Otherwise offer two or three clickable meal questions and a write-in. For an unnamed comparison, stick to the choices supplied. Omit unrelated photos and venue cards. Never install or run an SDK for this conversation.

### Finish the selected Playground

[Connect the chosen Playground](references/onboarding.md) from the saved result. Only a separate deployment uses the starter and its SDK dependencies. For independent play in ChatGPT, check ChatGPT Sites and use the [official starter](references/independent-setup.md#bind-the-owner-through-the-agent) with owner-only access. Reuse the existing Site and run after interruption. Verify the owner, actual saved answers and working Playground before sharing its link.

An in-chat companion can be ready while its Playground is still pending. Continue an authorized deployment without waiting for a meal answer. If the owner needs to request it, show **Continue private Playground setup** beside the meal choices. That action resumes the same Matie without sending the meal draft. If this host cannot deploy, give the [private continuation](references/independent-setup.md#continue-from-chatgpt) for a capable Agent. Never claim an unverified save or deployment.

## When another Agent handles deployment

Keep the record internal. Never display a JSON configuration, a download or a copy button for moving answers. The deployment Agent reads the authorized private conversation directly. Show only the confirmed choices, current progress and next action.

If a web host cannot resolve relative references, open the applicable guide directly. Use [First Taste](https://matestable.com/skills/matie-taste/references/first-taste.md) for the interview, [account connection](https://matestable.com/skills/matie-create/references/onboarding.md) for official play or [private deployment](https://matestable.com/skills/matie-create/references/independent-setup.md) for independent play. Fetch only what the current decision needs.
