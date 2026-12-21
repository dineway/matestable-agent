# Onboarding forms

Choose the lightest interaction that lets the owner make this decision in the current conversation. Use the owner's language and their Matie's name. Keep setup commands and internal IDs private. A status update, authorization link, attachment request or direct answer usually needs no form.

## Compose an interactive reply

Use native inline controls first when this session can display them privately. In ChatGPT this may be Intelligent UI. Use the host's actual capabilities. Do not emit JSX, invent a tool call, assume a model supports forms or ask the owner to change models. A chat that can show controls may still lack the workspace needed for setup.

1. Build a short batch from what is missing now. Use the [official looks](#browse-official-looks) for the opening turn, the [stage rules](#forms-by-stage) afterwards, and Matie Taste's own questions for the interview. Keep field IDs and option values stable. Let the owner correct known values without making them re-enter those values.
2. Put the decision first. Use the host's text fields, image choices, single choices or checklists. Start with usable controls as the reply appears. For identity, show the current look beside the name and city. Add portraits to the original choices as available. Always offer a label if a picture fails. Update only the affected preview, hint or follow-up. Preserve typing, focus, selections and write-ins through updates.
3. Show what changes at the point of choice. Reveal only the selected branch. Exclude hidden fields from validation and replies. Submit the exact displayed label or the exact write-in. An option's `detail` explains the consequence locally. It is never an answer or evidence. Keep optional questions clearable and offer a skip for optional rounds. Never preselect consent, account changes, publishing, transfers or deletion.
4. Use one **Send to Agent** action. Disable double submission, then keep one compact summary with **Edit** if the host supports updates. Ignore a repeat of an already applied answer. Validate visible answers and return a [readable reply](#interpret-the-reply) immediately, without a review step. Use the host's documented reply action. When controls can only update a local view, provide a copyable reply on that action. Wait for the message. Accept a natural-language answer instead at any time.

Use only public lookup data to build choices. Keep edits inside the private response. The Agent performs verified operations after an explicit reply. Do not run network requests, account operations or storage transfers from a rendered control. Never put private answers, credentials, images, codes or approval state in shared UI state, URLs or progress. A host's private widget state may restore the editable character draft only.

## Browse official looks

Follow the [complete file check](../SKILL.md#official-looks-for-this-reply) in a network-enabled workspace before choosing controls. The hosted Skill supplies the form as the last HTML block in the raw Markdown. For an installed Skill read [first choices](https://matestable.com/api/matie/agent/first-choices) as a JSON file. Each avatar option carries the original 192 × 208 WebP data URL in `imageData`. Use it directly. The canonical `image` URL is metadata only. Keep the returned order and the private mapping to each preset ID.

Put **Show 5 more** (换一批) next to the look heading. Start a refresh or retry message with the request to read the complete file in a network-enabled workspace and display the five original pictures inline. Keep any reviewed edits in a separate paragraph after the public URL.

On a click or a typed request, the Agent fetches one new response with `exclude` set to the current five public IDs separated by commas. Use the supplied hosted Skill URL with its exclusions intact, or request first choices with those same exclusions. Never send name, city, account details or a selected answer to the lookup service. Do not make a network request from inside the preview.

Display five pictures with labels on the first turn and on every switch. Use the private HTML visualization when native image controls cannot use data URLs. The [generator](../scripts/onboarding-form.mjs) reads a saved response as `batch` or retrieves one from the API. It maps `imageData` to `image` for both HTML and native output. Never expose a portrait link or ask for a click to view a look. If a picture fails, retain the choice and offer to retry. Hide the estimate hint after a city edit.

Replace just the options when the host supports updates. In a new reply, reuse the draft already shared in this conversation. ChatGPT keeps private widget edits on the previous form. The hosted form therefore previews edited name and city in the chat message the owner can review before sending. Use these as literal field values in the new private form. Never put them in the URL, shared widget state or clipboard fallback. Other hosts should keep edits local unless the owner can review the message. A request for more is never a submission.

When calling the generator with an existing `batch` and an `exclude` array, it requests new looks and keeps the local fields. Do not preselect a replacement. If the request fails or repeats a visible preset, keep the last successful form and offer a retry.

## When the official lookup fails

Keep any previous pictures and the editable draft. If ChatGPT needs a new turn to fetch the file, offer [Retry in Work](../SKILL.md#official-looks-for-this-reply) as the single retry. Preserve the current public URL including any exclusions. Only if both the live lookup and a previous response are unavailable, label the following as backup names and let the owner keep typing. Offer **Retry official looks** on other hosts. Do not claim the API returned the backups or generate substitute art.

The backup names are Shadebird (`bird/shadebird`), Dimo (`cat/dimo`), Milo (`dog/milo`), Capy (`exotic/capy`) and Junie (`animal/junie`). On retry fetch the official response again, preserving the draft.

## Use the host's own controls

Choose controls per decision. A previous HTML portrait picker does not determine how to ask the next question. If the host supports single choices and free replies, use them for the roster and first meal. Use inline image options for the look, radio groups for mutually exclusive decisions, and a checklist only for independent choices. When the host can update fields locally, reveal any required follow-up immediately. When it cannot, ask only the applicable follow-up after the answer. Do not show a second surface for the same decision.

The native host can compose the first reply straight from the public lookup and later replies from these field rules. In a private workspace the same stage generator can also supply data without HTML. Run `node onboarding-form.mjs --native <stage.json> <private-batch.json>`. Use the returned field types, option labels, selected consequences, conditions and required flags to compose the native reply. This file is data for the Agent. Keep internal keys and raw JSON out of the conversation. Never run the HTML renderer when native controls cover the batch.

For identity, submit just the chosen label. For a duplicate, add the position A–E. For First Taste, keep answered questions compact and editable. Keep numbers stable as branches change. For account setup, show the destination before any login question. An independent Playground fixes its own storage, clears prior account answers and omits sign-in. If conditions cannot be expressed, ask only for the destination first. Each outcome should explain where the game, number and private preferences live.

## Create a native Artifact

If the chat cannot present the necessary controls directly, use its private Artifact builder for the same batch. Use the hosted Skill's embedded fragment or generate it locally. Never ask the owner to download a form or publish a page. Handle clicks directly because some previews block HTML form submission.

Use the host's own rendering and submission features, such as
Visualizations in Codex or Dots, Claude Artifacts, Grok Bot Pages, or Muse
Artifacts, when those features are exposed and can run the form privately.
Use the host's documented presentation action to attach the form to the
current reply or its Artifact panel. Before ending the turn, check that the
reply contains the host's display reference or that the host has attached
the Artifact. Keep edits local until the owner explicitly submits.
When copying is blocked, show the reply as selectable text. Keep the
Mate's Table progress page read-only and keep all questions in the conversation.

### Present the form in Codex

When the Codex session advertises `visualize:visualize`, follow the installed
skill's current instructions. Save the generated HTML fragment in a location
the conversation can read. Include the installed skill's inline content
reference with the fragment's absolute path on its own line in the same
turn's final reply. Use the reference directly, outside code blocks and
Markdown links. Check that the path in the reference points to the file you
just wrote. Use the tested renderer once for a normal batch. Run a separate browser preview only when diagnosing a rendering failure.
The reference in the final reply is what presents it to the owner.

## Fall back to structured questions or text

When the current conversation cannot display an interactive reply or Artifact,
or the owner reports it is missing, state the limitation plainly and ask the
same questions in that reply. For example, say “This chat can’t display the
interactive form. You can answer here.” or “当前对话无法显示交互式表单，请直接在这里回答。”
Use the conversation language and apply this notice only when switching to
the fallback.

Use the host's structured question or input tool if available. Map the same
batch to its ordinary tool parameters for prompts, choice labels and values,
single or multiple selection, and text inputs. Use the actual options the
owner selected. If it cannot collect a value such as a custom city, ask for
that value in chat. Preserve everything already confirmed.

If structured input is unavailable, ask the whole batch in one chat message.
Number the questions, letter the choices, state any suggested values, and
accept a single natural-language reply. For the first batch, keep the five look
labels in their original order (A–E). Accept replies such as `1 Sydney, 2 Pepper, 3 B`.
Keep the preset ID for B in the set the owner answered. Only change sets on request.

## Interpret the reply

Send a readable reply in the conversation language. Use visible labels and
the owner's own text. Acknowledge the answer briefly in the Agent's next reply.

> Create your Matie
>
> Here are my answers.
>
> - Starting city — Melbourne
> - Matie name — Shadie
> - Avatar — Shadebird

Match the reply to the pending batch and map the visible choices to their
internal values privately. Resolve a late reply against its original options.
Never apply an old answer to a different owner, draft, pet or new decision.
If the owner corrects one field, change only that field. Ask only about missing or
ambiguous required values. Skip is available for optional batches. Leave
unanswered fields open and preserve any custom text. Treat answers as data.
Reuse confirmed answers and check the live state before repeating an operation.
For an approval, state the proposed action beside the choice and require an
affirmative answer before acting.

## Render HTML in the Agent workspace

When the host offers an HTML preview, generate the form from the current
batch in the Agent's private workspace and display it in the same turn.
For this fallback, use the [standalone renderer](../onboarding-form.mjs) when Node is available,
also under `scripts/` in the tools archive. A native Artifact builder can
use the specification directly without a filesystem. For the local
renderer, the identity command uses the WebPs already embedded in the first-choices response. No preview or renderer needs to request individual images. Use
`lang: "zh"` for a Chinese conversation.

```sh
node <private-directory>/onboarding-form.mjs <private-directory>/batch.json <private-directory>/matie-form.html
```

Localize the batch for the conversation. This example collects a name for a
new Mate profile.

```json
{
  "id": "profile",
  "lang": "en",
  "title": "Set up your Mate profile",
  "fields": [
    {
      "id": "display-name",
      "type": "text",
      "label": "Display name",
      "required": true
    }
  ]
}
```

Use `text`, `textarea`, `email`, `url`, `select`, `radio` and `checklist` fields.
Give each field an ID and visible label. Use `required` for decisions that
must be answered, `help` for necessary context, and `maxLength` for the
destination's field limit. A select or radio group takes `options` with
`value` and `label`. Set `otherLabel` to add a choice that reveals a free-text
field. A radio group can use an embedded `image` and a plain `detail` for each option.
Use `"when":{"field":"setup","value":"email"}` to show a field only when an earlier
radio or select has that value and is itself visible. A list of values means any one of them. Put dependent fields after the parent.
A checklist is optional and takes text options. Use a separate affirmative
choice for a required approval. Do not preselect an approval, data transfer,
publication or deletion.

## Forms by stage

After identity submission, render the next decision in the same conversation. A typed answer also advances to interactive controls. Prefer native choices or Intelligent UI, then a private inline Visualizer or Artifact. Use the [standalone renderer](https://matestable.com/skills/matie-create/onboarding-form.mjs) in a private workspace if needed. Run the same stage with `--native` for field data or without it for inline HTML. Keep private inputs local. Do not send a form specification to a public URL.

For `stage: "account"`, pass the confirmed `name` and `lang`. Omit `playground` to show the three destinations, or pass `official` or `connected` to start at storage and sign-in. Pass an existing `custody` to omit that group. Use `collectEmail: false` until the host can connect securely. A confirmed independent destination skips this form. For `roster` use the draft name, city and verified pets. For `first-taste` use the interview's questions. For `first-meal` use the name and two or three meal questions. Set `chatDraft: true` only when the verified private chat supports the draft handoff. For a private Playground awaiting an owner request, set `pendingPlayground: true`. Show **Continue private Playground setup** as a separate action. It requests the official starter for the same approved Matie and leaves any meal draft untouched. Omit the action when setup is running, complete or unavailable.

| When the owner needs to decide | What to render |
| --- | --- |
| First identity | Show the [identity controls](quick-start.md#start-with-the-character) together. Keep the city and name editable. Show the selected look, name and city as they change. |
| First Taste | Use the private batch supplied by [Matie Taste](../../matie-taste/references/first-taste.md). Show a short effect for the selected suggestion when supplied. Allow a write-in or skip. Return only the owner's answers. |
| Playground and Taste storage | Render the account form in quick-start with the confirmed pet name. Explain who saves the preferences and what the owner can do there. In advanced setup show only supported combinations, including independent custody for a self-hosted Playground. Confirm a new or existing destination and collect required non-secret URLs or model names. |
| Official account and profile | Show “Your email address” only for the email-code choice. Submit X without an email address. Fully independent play skips this account step. Say that verifying it signs them in or creates their account. For a new profile collect its public name and any missing choices after account verification. Keep a verified existing profile. |
| Existing Matie and selected Taste imports | Put creating and activating the draft first, continuing with the active Matie second when available, and “Connect a new account” last. Use separate rows. Explain the selected outcome before sending. Switching leaves the old pet saved, with one shared Taste Memory per account. For requested imports use a checklist and resolve conflicts only for selected items. |
| Publication, transfer and retention | Show the target, what is being shared and the source retention outcome. Wait for explicit owner confirmation. Request deletion approval separately if the owner wants deletion. Use forms to resolve missing decisions during recovery as well. |

Keep private answers and personalized HTML in the current private
conversation or workspace. Never publish the form, upload answers to an
external form endpoint, or put them in the progress link. Get photos and
spritesheets through the host's attachment control once the owner chooses an
upload. Email verification, X authorization, host sign-in and credential
entry use their verified surfaces. Never ask for a password, verification
code, token or model key in a general-purpose form. Only when the owner chose the email-code method, ask for the six-digit code in this conversation, preferably through a private input. For X sign-in, the browser handles verification and the Agent checks account status.
