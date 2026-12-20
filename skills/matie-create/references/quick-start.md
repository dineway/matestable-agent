# Guided setup in the Agent conversation

Use the [interaction rules](forms.md) for each round. Give one next action. Reuse confirmed answers and the same preparation on return. Ask for photos through the host's attachment control.

## Collect setup choices and first Taste

### Start with the character

Before account details, installation or progress links, show one editable identity in the current reply. Skip this step when the owner has already confirmed all three values.

For native replies, read [first choices](/api/matie/agent/first-choices) once, relative to the Skill origin. Add `lang=zh` for Chinese and `include=collection/slug` for a requested public preset. No personal input goes in this request. Use the returned `identity` fields as data in the host's own controls. Keep the option order for text and structured replies too. If that lookup fails, the [interview](agent-interview.json?format=json) lists separate city and avatar lookups. Use a short timeout. Leave unknown values open and allow a named look if images fail.

- `city` is editable text. Label a network suggestion as an estimate, leave it blank when missing and prefer the owner's own city. Resolve confirmed text to a supported ID with [the directory](/api/matie/agent/cities) before official setup. Ask only for a missing or ambiguous match. An official number keeps its issuance city. Dining searches can use a different city.
- `name` defaults to Matie. Use the name the owner already gave you.
- `avatar` is one choice among five different collections. Keep the full returned preset ID. If a requested preset is unavailable, let the owner choose another. The owner's profile portrait is separate.

For a local HTML fallback, use the [generator](forms.md#render-html-in-the-agent-workspace) directly instead of fetching the options twice. `--identity` takes the Skill origin, output path, language and optional preset ID. To carry over a partially filled draft, use private input `{"stage":"identity","origin":"<skill-origin>","lang":"en","name":"<given name>","city":"<given city>","avatar":"<chosen preset>"}`. Omit unknown fields. If you already fetched first choices, include the unchanged response as `batch` in this input to keep the same five options without another lookup. Keep the same generated fragment on return.

### Connect the owner

Confirm the host can run the tools and keep files privately before requesting account details. If it cannot, offer one ready-to-paste instruction for a private Agent workspace. Include the Skill URL and confirmed character values only. Explain that setup has not run yet. Do not carry email, credentials, Taste, approvals or progress fragments into the instruction. Continue from those choices in the capable workspace.

First offer three places to play. Show the selected outcome in place. On Mate’s Table or a connected Playground, show the private preferences location and the email code or X choice in the same reply. Reveal the address field only for email and explain that verification signs the owner in or creates an account. X continues on the website. A fully independent Playground keeps its own game and preferences and has no official number. Hide all Mate’s Table sign-in fields for that branch. Only submit choices from the visible branch.

| Owner's choice | Playground | Private preferences | Sign-in |
| --- | --- | --- | --- |
| Play on Mate’s Table | official | hosted | X or email |
| Keep just preferences on my site | official | independent | X or email |
| Connect my own Playground | connected | ask hosted or independent | X or email |
| Run everything on my site | self-hosted | independent | none |

For the stage generator use `{"stage":"account","name":"<chosen name>","lang":"en"}`. Supply `playground` and `custody` when already chosen to omit resolved fields. For an already selected self-hosted world, continue directly to First Taste. Use `"signInOnly":true` to change accounts. For independent or connected setup follow [Agent onboarding](onboarding.md).

For a Mate account, run [quick setup](#run-the-prepared-flow) with `taste: {}` to begin verification. Then read `remote --path identity`. When `hasAccountTaste` or `existingMatie` is true, skip First Taste and read the roster. Otherwise [delegate First Taste](#delegate-first-taste) and pass its private result to `first-taste --directory <workspace> --input <private-file>`. For standalone play, delegate before local setup. To try more looks before registration use `matie-onboard edit-link --directory <workspace> --origin <site-origin>` and share the private setup link.

Keep an existing verified profile. For a new one, collect only the missing name or portrait and explain which identity will be public. One explicit choice can approve publishing the new character and saving selected preferences privately. Explain that the Agent keeps a readable backup. Deleting the source requires separate approval.

## Delegate First Taste

Invoke [Matie Taste](../../matie-taste/SKILL.md) in its First Taste mode in this
conversation. Pass the confirmed city and Matie name, the owner's approved
evidence already in context, and the current form workflow. Matie Taste recalls the Agent’s existing meal memories before choosing questions. After saving its First Taste result, let it apply any returned overflow to the same private preparation before the handoff. Pass the private
preparation workspace if one already exists. In a host with skill invocation,
invoke the installed `matie-taste` skill by name. Otherwise, read its linked
entry point from this Skill's origin and follow the First Taste reference it
selects. Resume onboarding when Matie Taste returns its result or the owner
skips. Keep ongoing skill installation and connection registration for the
[final handoff](#give-the-owner-a-way-back).

## Run the prepared flow

At the email step, send only the private setup link described below. Use the persistent private
filesystem provided by the host. If an older CLI supplies both a private setup link and a viewing link for email verification, show only the private link. Reuse compatible Agent tools if installed.
For a local installation, use the installed `matie-create` folder directly. For an HTTP Skill, fetch `/skills/matie-onboard-tools.tar.gz` from the same origin and extract it to a temporary directory. In either case run
`node <extracted-matie-create>/scripts/prepare-agent.mjs <absolute-private-workspace> --install`.
The launcher keeps the pinned CLI in the workspace for later use by Matie Taste.
If an existing preparation uses an older CLI, install the new tools in a separate
private directory and pass the existing preparation to the new command with
`--directory`. Preserve the saved preparation and its credentials.
See [SDK preparation](onboarding.md#preparation-before-login) for other tool environments.

Keep the input and a stable request UUID privately:

```json
{
  "city": "sydney",
  "name": "Matie",
  "avatar": "<confirmed collection/slug>",
  "choice": { "playground": "official", "custody": "hosted" },
  "taste": {},
  "account": { "email": "owner@example.com", "method": "email" }
}
```

Replace the example values with the owner’s selections. Leave `taste` empty until account verification. For standalone play omit `account` and use the local interview result or `{}` after a skip. Run
`matie-onboard quick-setup --directory <workspace> --origin <origin> --input
<answers.json> --request-id <uuid>`. It initializes the character, saves the
answers and choices, and starts account verification.

For email, share only `result.privateBrowserUrl`, labelled “Open <name>’s setup”. It shows progress and signs that browser in after verification. Say “Open this on the device you’ll use, then send me the six-digit code from your email.”

For X, use `"account": {"method":"x"}` and send `result.authorizationUrl` intact. Its fragment restores this draft’s name and look in the owner’s browser. The website handles any email verification. Poll `account-status` for this preparation; once verified, continue with the account and roster. A pending X result means wait for browser sign-in. Reserve `verify-code` and chat code prompts for the email method. The owner opens it on the device they want to use and selects **Continue with X**. If a previous link points directly to X or reports `state_mismatch`, run `connect` again for the same preparation and share the new Mate’s Table link. For an older CLI that returned a first-party link without a fragment, use the current tools with the same preparation to regenerate it. If already verified, share the checkpoint from `status` and continue. See [connection expiry](onboarding.md#official-account-x-or-email) if the setup link has expired.

Use `live` if the host can keep a process
running. A separate read-only link is for an explicit sharing request or a later update on a host without live support. Never put it beside the private setup link. On another browser, or after a missed update, run `status` to generate a fresh recovery link. Share progress, never credentials.

For official Playground with hosted Taste, call `matie-onboard complete-hosted
--directory <workspace> --origin <origin> --request-id <uuid>`.
Run it after account verification and any required initial interview.
Resume the same command when a reported waiting step has been addressed.
A completed account goes directly to the Matie choice, or to `finish` if this preparation already activated a pet. Keep the owner’s home city and the pet’s departure city separate.
For a new profile provide `--input <profile.json>` with
`{"title":"Owner nickname"}` and the confirmed attachment with
`--file <portrait> --mime image/png` (or JPEG, WebP, AVIF).
When the result says `existing-matie` and the roster is empty, register the already confirmed first pet with the create action below. Keep the existing account Taste. For a populated roster, use the actual returned pets. For an HTML fallback pass `{"stage":"roster","name":"<draft name>","city":"<draft city>","pets":[...],"lang":"en"}` to the generator. In every surface, give each choice its own row in the order below. Wait for the owner's selection.

- Create and activate the draft in its chosen city. Explain once that the owner can switch back to the current Matie. Submit `{"action":"create","name":"<confirmed name>","avatar":"<confirmed preset>"}` with the same connection on retry.
- Keep using the account’s currently active Matie. Show its name, city and number. Include this choice only for the pet marked `active`. Submit `{"action":"use","petId":"<active pet id>"}` to `remote --path onboard/pets`.
- Connect a new account. Choose the sign-in method and run `change-account`. Collect an address only for email-code sign-in. Keep the draft local.

Then run `finish` to verify the saved entrance. Never rename the old pet to create its sibling.
Use the same reference for connected or independent hosting.

## Give the owner a way back

Share the final Playground URL and, for Mate’s Table accounts, the named chat URL returned by `finish`. For connected play, open the account’s owner URL. The custom site root is the visitor link and is available separately in settings. The owner
can email a fresh sign-in link from the login page on another browser.

Use the sibling [Matie Taste](../../matie-taste/SKILL.md) folder or fetch `/skills/matie-taste.tar.gz` from the same Skill origin. Install it as the ongoing skill using the
host's supported skill installation. Register the completed connection using
its [connection guide](../../matie-taste/references/connection.md).
Check that the new skill is available to a fresh conversation. For Codex use
its Agent Skills discovery path such as the user's `.agents/skills`. For a
cloud Agent use the host's persistent skills installation. If installation
is unavailable, share the Matie Taste archive link and explain which step needs the host.

Invoke Matie Taste for the first walkthrough using the completed connection.
Have Matie Taste run its **first meal after setup** step in the same private conversation. Present its personalized choices. For local HTML pass `{"stage":"first-meal","name":"<active pet>","lang":"en","questions":[...]}` to the form generator with the actual questions supplied by Matie Taste. Include a free reply. Answer the selected question directly. Keep these private choices off the progress page. Explain beside the choices that the selected question opens as an editable, unsent draft in this Matie’s private chat. After submission, follow the first meal handoff in Matie Taste. Never transfer the other options, branch details or the interview transcript.


## Measure a test run

Keep one timing file in the Agent's private preparation directory. The tools archive includes `scripts/timing.mjs`. Record observed milestones with `node timing.mjs <private-file> <event> <unix-ms>`. Host timestamps can be recorded together after the run. Only event names and timestamps belong in the file.

Use `requested`, `form-generated`, `form-visible`, `owner-submitted`, `code-requested`, `email-received`, `code-submitted`, `browser-signed-in`, `deploy-started`, `deploy-finished` and `ready`. Use an actual host display event or browser observation for visibility. The local renderer emits a `matie-form-interactive` Performance mark. Leave unobservable events absent. The `report` command returns durations in milliseconds and null for unavailable intervals. For total Agent execution time, sum the host's recorded turn durations; user reply gaps and email delivery may overlap. Compare cold official, returning and self-deployed runs separately.
