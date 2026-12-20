# Connect the Matie created in chat

The Agent owns setup. The person answers in the conversation. Keep terminal commands, private files, credentials and deployment logs out of the replies. Do not put preferences, login details or a whole profile in links. Never send the user to a web form to create a Matie.

## Private state and progress

In a private Agent workspace, use [the Skill helper](../scripts/prepare-agent.mjs) with Node 20 or newer. Use the same absolute directory for each action. It has no package dependencies. The helper is optional in a host with its own private tools. A text-only chat can use the confirmed context for meals without implying persistence or a deployment.

1. Save the [confirmed record](quick-start.md#keep-the-confirmed-matie) in an owner-only file. Use `taste: {}` before account verification. On a fully independent site use the result of First Taste or the explicit skip.
2. Run `node prepare-agent.mjs save --directory <private> --input <record>`. Pass an explicit `--origin` for local Mate’s Table tests only. Run `node prepare-agent.mjs status --directory <private>` to resume. A save records this Matie in the Agent workspace. It does not create a site.
3. Provide the returned progress link if useful. The status page receives a display-only update and clears its fragment. It has no creation or confirmation step. Give just one link at a time. At sign-in use only the private link for that run.

The actions below use the same `node prepare-agent.mjs <action> --directory <private>` prefix. Put JSON in a private `--input` file. Add `--request-id <uuid>` for a write. Reuse the UUID for retries of the same choice. Remove temporary code files as soon as verification finishes.

## Connect an official account

Use this section only for official or connected play. Before asking for an email, check that the host can make authenticated requests and keep secrets privately. A web search result or a rendered form does not provide this ability. When unavailable, preserve the confirmed identity and mode, and continue from the same authorized private chat in a connected Agent. Never ask for passwords, cookies or access tokens in chat.

1. Use `connect` with `{"method":"x"}` or `{"method":"email","email":"<owner address>"}`. Verification also registers a new account. For X, send only `authorizationUrl` intact. Finish any X email check on the website and run `account-status`. Never ask for a second code. For email give only `privateBrowserUrl`, explain that this pairs the browser, then run `verify-code` with `{"code":"<six digits>"}` from the private reply. Neither link creates a Matie.
2. Read `account-status` before First Taste. If a signup profile is missing, use `profile` with the confirmed public nickname in `title` and an approved public portrait. With explicit permission to reuse the selected public look set `useMatiePortrait: true`. Otherwise use an approved `avatarUploadId` or the verified X profile picture when available. The public Mate profile and the Matie character are separate. For the choices stage use `{}`. Preserve a completed profile. Never change the person's city to move a character.
3. Review the draft and active Matie in the [conversation](quick-start.md#connect-the-owner). To choose another account, use `change-account` with the new sign-in choice and a fresh action ID. Do not transfer the previous account's Taste.
4. For hosted Taste, use `confirm` after the relevant submission. For first creation pass `{"action":"create","taste":{...}}` with the approved First Taste, or an empty object for a skip. With existing Taste pass `{"action":"create"}` or `{"action":"use"}` for the current pet. Reuse keeps account memory and previous pets. A stale selection requires reading status again. An interrupted response requires checking `finish` before any retry.
5. `finish` checks the actual account, pet, number and owner entrance. For connected play, [connect the custom frontend](#connected-playground) if the result is waiting on the runtime. Return the verified owner's Playground and chat links. A public visitor page cannot confirm readiness.

The helper uses the [Agent API](/api/matie/agent/openapi.json). A host with private HTTP actions can use the same endpoints directly. `remote --path <path> --output <new private file>` supports documented operations with the scoped account connection. POST only after a specific owner request, with the private input and request ID.

## Independent Playground

Skip all Mate account operations. Hand the approved record to the [deployment Agent](independent-setup.md) after the conversation has created the Matie. Reuse a known Site ID after an interruption. Never build a substitute form or ask the owner for an archive. For an existing instance, verify the owner and read its current state. Only apply explicit changes through the normal versioned editing tools. Never initialize it again.

## Connected Playground

Invoke [Matie Playground Build](../../matie-playground-build/SKILL.md) with the verified account connection. Obtain the challenge, deploy the connected frontend, and submit the signed binding using the [Agent connection steps](../../matie-playground-build/references/connection.md). Use `remote --path playground/...` with the private run directory. Keep game state, trips and official number on Mate’s Table. Run `finish` to verify the proof and return the signed-in parent entrance.

## Independent Taste with an official game

Keep the Mate registration and personal Taste separate. Bind the approved record to the private Taste site first. Use the site's authenticated `onboarding/status` and verify the intended writable instance. Supply its `instanceId`, the confirmed choice, site root, and a scoped Taste connection through `onboard/independent` as documented in the Agent API. Keep service authorization and any provider key in the host's secure settings. An existing signed transfer must finish using the original source and destination, matching receipt and release. Never replace an existing archive with a new First Taste, create a second writer or fall back to hosted storage. Confirm the official connection using `finish`.

## Verify and return

Check which actions really completed. Keep the person in the same conversation for the first meal. A working Playground and replies from its own provider are separate results. A saved question, configured key or visual preview is insufficient to claim a model reply. On interruption, reuse the existing record, connection and deployment. Resume only the next missing step.
