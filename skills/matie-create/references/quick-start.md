# Guided setup in the Agent conversation

Use the [interaction rules](forms.md) for each round. Show one active question group at a time. A later edit replaces the earlier answer. Reuse the same run on retries and resume.

## Start with the character

Show [five official portraits](forms.md#browse-official-looks) from one response. **Show 5 more** asks the Agent for five fresh looks on demand. Keep the draft open. Never select a replacement or submit on refresh. Map readable labels to preset IDs privately.

Resolve the confirmed city against [the registration directory](/api/matie/agent/cities?playground=official) before official or connected sign-in. The [whole catalogue](/api/matie/agent/cities) also includes cities without official numbers. If the list is provisional, keep the selection and verify it again before registration or a trip. Keep the spelling if a lookup fails. Never infer consent from a default, IP estimate or preview.

## Connect the owner

After identity submission, present one interactive destination picker. Prefer native in-chat choices. If the host cannot render them, use its private inline Visualizer with the [account form](forms.md#forms-by-stage). If a destination is already confirmed, omit the picker. Each subsequent choice stays interactive even when the owner typed the last answer. For official or connected play ask for Taste storage and sign-in together. New and returning users take the same path. Never ask which kind of account they have or select a default.

| Owner's choice | Game and trips | Private Taste | Mate account |
| --- | --- | --- | --- |
| Play on Mate’s Table | Official, with a city number | Account or own site | Email code or X |
| Connect my own Playground | Official, with a custom site | Account or own site | Email code or X |
| Run everything on my site | Independent, no official number | Same private site | None |

Write the chosen pair as `official` or `connected` with `hosted` or `independent` custody. For standalone use `self-hosted` and `independent` together and discard even previously entered sign-in fields. Do not confirm hidden choices. For this branch skip account checks and proceed to First Taste.

Check the host's private storage and connection tools silently. An ordinary ChatGPT conversation can make the companion and use it here. Only claim persistence beyond this conversation after a successful readback. If private deployment is unavailable, explain this before collecting private notes. Let the owner skip the interview. Keep the same conversation, never direct them to a generic homepage.

For a Mate account, follow [account setup](onboarding.md#connect-an-official-account) in this chat. Show separate single-choice groups for storage and sign-in. Ask for an email only if the owner chose that method and a secure account connection is available. If the account already has Taste, reuse it without another interview. In the roster picker, show the confirmed draft first, the active Matie with its city and number second if available, and **Connect a new account** last. Explain that activating a new Matie keeps the previous one available. An account change keeps the character draft and discards the previous authorization. Never move private answers to a different owner implicitly.

## Delegate First Taste

Invoke [Matie Taste](../../matie-taste/SKILL.md) in its First Taste mode in this conversation. Pass the chosen name, city, approved context and [form workflow](forms.md). If the host does not discover Skills by name, read that link and its [First Taste guide](../../matie-taste/references/first-taste.md) directly. Return the approved private result to this Skill. Skip with `{}`. Resolve corrections before the handoff.

## Keep the confirmed Matie

Use one private record for the run. Keep the values the owner actually submitted. Carry city as its confirmed catalogue ID, avatar as its full preset ID and Taste as the private object returned above. Generate a fresh UUID once for a new run. No email, access keys, cookies, raw transcript or approvals belong in the record.

```json
{
  "format": "matie-agent/1",
  "runId": "<stable UUID>",
  "name": "<chosen name>",
  "city": "<city ID>",
  "avatar": "<collection/slug>",
  "choice": { "playground": "self-hosted", "custody": "independent" },
  "taste": {}
}
```

In a chat-only host, keep this context in the private conversation. Where private files exist, write the record there with owner-only permissions and read it back. Use the [Skill helper](../scripts/prepare-agent.mjs) if available. It uses standard Node APIs only. The Agent may retrieve [the Skill scripts](../../matie-onboard-tools.tar.gz) itself. No external installer, archive from the owner or deployment runtime is needed for the conversation.

Act as the chosen Matie using the confirmed context. Offer a first decision that fits the city, time and meal, or answer the owner's actual request now. If the user asks for a different meal, adapt the answer. Avoid venue claims without current evidence. Do not ask for a key for this first conversation.

## Give the owner a way back

Use [the selected connection](onboarding.md) after the owner's submission. If a private deployment host is available, pass the record to it through that host's private tools. On a host with access to the same private conversation, read the latest confirmed answers directly with the owner's authorization. Never create a public share link, put answers in a URL, ask the owner to export a chat, or ask them to retype their data.

If an independent Playground still needs an owner request, offer **Continue private Playground setup** alongside the meal questions. Resume the same Site and run with the approved record. Keep any unsubmitted meal separate.

Record distinct outcomes for **Matie in this chat**, **Playground verified** and **replies on the site verified**. Show the named owner link and chat link only when available. A view-only URL never grants ownership. Keep using [Matie Taste](../../matie-taste/SKILL.md) for meals. Register a verified account using its [connection guide](../../matie-taste/references/connection.md) or use the site's own connected tools. An unconnected chat can use answers from that chat only.

## Measure a test run

Record observed milestones with `scripts/timing.mjs`. Separate time spent waiting for the owner, authorization and deployment. A form is visible only after the host actually displays it.
