# Agent-first onboarding

For new accounts start with the [guided quick path](quick-start.md). Use the
[same form workflow](forms.md) for owner decisions and missing information on
advanced and recovery paths.

## Preparation before login

Use Node 22.13 or newer with the installed `@matestable/matie-server-sdk`. Invoke
its `matie-onboard` binary (`npx --no-install matie-onboard` inside an installed
project). Published starters pin registry versions. An explicitly unpublished
local candidate uses its bundled verified tarballs; do not claim registry delivery.

If no compatible SDK is installed, use the local `matie-create` folder or extract
`/skills/matie-onboard-tools.tar.gz` from the Skill origin to a temporary directory and run
`node <extracted-matie-create>/scripts/prepare-agent.mjs <absolute-private-workspace>`. It verifies
the retained SDK archives and prepares pinned Node tools without creating an
account or Site. Run the returned npm install command in its tools directory,
then use the returned `matie-onboard` executable with `--directory` set to the
private workspace. Retain its lockfile; resume existing tools instead of changing
releases during a handoff. This also works with explicitly unpublished local
archives and does not publish anything.

1. Confirm the starting city, name and Avatar in the
   [first set of choices](quick-start.md#collect-setup-choices-and-first-taste).
   The default Mate's Table origin is `https://matestable.com`.
2. Create a private empty workspace. Write JSON input to a private file:

   ```json
   {
     "city": "melbourne",
     "character": {
       "name": "Matie", "personality": "direct", "instructions": "",
       "avatar": {
         "src": "/images/matie/avatar/bird/shadebird/spritesheet.webp",
         "alt": "Shadebird", "width": 1536, "height": 1872, "spriteVersionNumber": 1
       }
     }
   }
   ```

   Prefer importing `defaultPersonalCharacter` from
   `@matestable/matie-contracts/personal-settings` when producing this input,
   rather than guessing dimensions or paths. Use the confirmed city when
   creating the workspace and reuse that value when resuming it.
3. Run `matie-onboard init --directory <private-workspace> --origin <origin>
   --input <input.json>`. `preparation.json`, `taste.sqlite` and owned media are
   actual local state; no Matestable account exists yet.
4. [Apply the selected Avatar](#apply-the-selected-avatar) if needed. Then run
   `matie-onboard live --directory <private-workspace> --origin <origin>`
   in a separate session. During email setup, the private browser link also receives live updates. Share the plain viewing link only for a separate sharing request. The browser applies each update to its local run and clears the one-time URL fragment. Keep the live process
   running until handoff. Reopening the same workspace keeps the viewing link.
   The relay only forwards current reports. After reconnecting it requests a
   fresh report from the Agent. Keep private answers and sign-in codes out of progress. A browser pairing link is private to the owner. The nameplate shows `???` while an official number is pending. Independent play hides the number and the Mate’s Table account step.
5. Use the [destination and account choices](quick-start.md#connect-the-owner) for any missing decisions. For official or connected play, verify the account with the selected email or X method. Independent play goes straight to First Taste.
6. Read the verified account’s Taste status. Use its existing preferences when present. Otherwise [delegate First Taste](quick-start.md#delegate-first-taste) to Matie Taste in this conversation. For a personal setup without a Mate account, do the interview locally.

All commands require `--directory`. Use `status` to resume the saved preparation;
`init` does not reset it. `progress --input <status.json>` accepts the seven stage
IDs `matie,taste,playground,account,runtime,import,verify` and states
`pending,running,waiting,failed,complete,skipped`. `note` is an enumerated safe
code from the progress schema. Mark success only after its operation succeeds.
The CLI refuses manually completing verification. Local browser progress grants
no API authority, owner binding or official number.

### Apply the selected Avatar

Match the submitted look to the original five options and pass its private preset ID as `avatar` in quick setup. The CLI keeps the chosen look with the draft. The private setup link lets the owner shuffle or go back before registration. The last saved choice is used at handoff. Shared progress links only show the selected look. For an existing account creating another Matie, use the same preset ID for `onboard/pets`.

## Official account: X or email

For email-code sign-in, collect the owner’s email privately in chat and use the six-digit code issued for this preparation. For X, proceed directly to browser sign-in. Never request a password, model key or unrelated verification code.

`connect --origin <origin> --input <confirmation.json> --request-id <uuid>` starts
only the chosen confirmation. Input is `{"email":"owner@example.com","method":"email"}`
or `{"method":"x"}`. Keep its generated `account-connection.json` private (0600); it
holds the Agent credential, separate from the display record.

- Email: send one private “Open <name>’s setup” link. It shows progress and signs that browser in. Ask for the six-digit email code in this conversation. Pass it through stdin to `verify-code`, then resume the saved preparation. An ordinary progress link only shows status.
  Existing verified accounts are reused by that email; no X identity is invented.
- X: share the complete first-party Mate’s Table URL, including its draft fragment. The owner selects **Continue with X** in their browser and completes authorization there. If an older link opened X directly, run `connect` again in the same workspace for a fresh entry.
  Any required email code is entered once on the website. The browser returns to this preparation’s status page. Poll `account-status` and resume when verified; do not send an Agent email challenge or ask for another code.
- Visiting `/matie/onboard/authorized/` alone never authorizes the Agent. The
  successful authentication callback grants access only to the verified account selected through the chosen sign-in method. Wrong owner, replay, expiry and revoked connections fail.
- Pending confirmation lasts 30 minutes; email codes last 10 minutes.
  For an expired pending X approval, run `connect` with `{"method":"x"}` in the same preparation. Current tools issue a new sign-in URL and retain the name, avatar and Taste draft. Keep the old link expired. For a revoked connection or an expired account credential, reconnect the owner explicitly.

After verification, `remote --path identity --output <private-result.json>`
reports the signup stage. For a completed account, resume the pet choice or check readiness for the pet already activated. Reuse the owner’s profile, including their home city.

Only for unfinished registration, save the required owner profile with `remote
--path profile --input <profile.json> --request-id <uuid> --output <result.json>`.
The profile uses the existing owner model (`title`, owner’s `city_slug`, other
supported signup fields), with `finish:true` and optional `participation:false`.
Use the owner-controlled portrait upload or already verified X portrait required
by this account model. Never invent a human photo, X handle or consent. Multipart
media uploads use `/api/matie/agent/media`; keep the local credential in the
Authorization header, never the body or URL. New Agent profiles avoid a second
cold-start Taste initialization before import.

If this account has saved Taste, reuse its custody and skip the first interview for a new pet. Use the three [account choices](quick-start.md#run-the-prepared-flow) in the Agent conversation. Keep the active Matie and its account Taste separate in your reply. Delegate only owner-selected draft additions to [Matie Taste](../../matie-taste/references/memory.md#selective-import-during-onboarding).

## Bring prepared Taste to the chosen runtime

Use the existing signed one-writer transfer; never copy an owner ID/database to
claim another instance. For `prepare --destination`, pass the confirmed
destination's origin without a path or trailing slash. Select **retain** or
**delete** for the local source in the [onboarding form](forms.md#forms-by-stage).

**Hosted Taste:**

1. `prepare --destination <matestable-origin> --retention retain --output <bundle.json>`.
2. POST the bundle's `archive` and the saved `choice` to `onboard/import` through
   `remote`. Destination is read-only; save its `receipt` privately.
3. `release --input <receipt.json>` returns a signed source release. The local
   source stays a read-only backup (or is deleted under the explicit choice).
4. POST `{"release":<release>}` to `onboard/activate`. It validates the original
   source signature before enabling hosted writes. No history is implicitly merged.

**Independent Taste:**

Offer to deploy a new Site or connect an existing service. When reusing an
existing Matie, follow the selective import instructions below instead of
restoring the local archive.

1. Build the personal runtime from the clean maintained starter, following
   [independent runtime setup](independent-setup.md). For local-only work run it locally.
   Bind the intended owner through the host's real supported authentication.
2. In **Connections & models → Agent connections**, create a scoped Owner key
   for the Agent; save it privately. A Taste-only key is suitable for Matestable's
   connection, not general owner commands. This does not bypass private Sites
   hosting access. Use a supported host service credential separately if offered;
   otherwise complete the private session flow before continuing.
3. `attach-runtime --input <private-runtime.json>` accepts
   `{"kind":"personal","origin":"https://your.site/","clientKey":"..."}`
   with an optional separate `siteAccess`. It never accepts a model-provider key.
4. `prepare` to that exact runtime origin. Through `runtime`, POST
   `transfer/restore` with `{"archive":...}`, save the receipt, `release` at the
   local source, then POST the signed release directly to `transfer/activate`.
   Read `runtime --path onboarding/status` to verify digest, activation and writes.
   Activation checks the signed release against the writable target and updates
   import progress. If the readback was interrupted, repeat that status read on
   the same site. Do not start a second import or manually mark it complete.
   The model step distinguishes an absent key, a configured model awaiting its
   first saved reply, and a verified reply. The independent site has no
   official account step or number.
5. Configure server-side `AI_GATEWAY_BASE_URL` and `AI_GATEWAY_API_KEY` through
   the host's secret interface, never through the public page. Run and reopen a
   small owner-approved real chat using the exact selected model. A key existing
   in configuration is not evidence of a saved reply. API-key deployment works
   when this setup Agent exits; local Codex runners have a separate availability
   requirement.
6. For official/connected play POST `onboard/independent` through `remote` with
   the choice, Site root URL, **Taste-only** client key and verified transfer
   receipt. Custom Avatars require `appearance:{character,avatars}` from the
   prepared archive. Include only the name and Avatar in `character`. The main site verifies the registration summary, then discards the supplied key. Store the ongoing private connection in the Agent workspace.
   Main-site private Taste stays read-only and empty. Owner Taste/chat entrances
   open the independent runtime; official game authority remains at Matestable.
   An unreachable or revoked service produces a recoverable error, not fallback
   hosted memory. Official connections support Sites root URLs and explicitly
   configured local development origins.

If the owner requested an initial X import, resume
[Matie Taste’s X setup](../../matie-taste/references/x-setup.md) after the
independent runtime is bound and its Taste is active.

**Connected Playground:** use `matie-playground-build` and the existing proof
challenge/binding APIs, now also available through `remote --path playground/...`.
Bind and verify the custom frontend; creating a Site does not bind it. Owner
identity, trips, coins and the immutable official city number remain official.
An independent Taste service and a connected frontend may be separate Sites.

**Existing independent Matie:** Before writing, show the destination's current
name and Avatar alongside the prepared values. Ask the owner to select any
appearance fields to bring over. Delegate Taste entries to
[Matie Taste](../../matie-taste/references/memory.md#selective-import-during-onboarding).
Keep the same runtime owner and city. Use versioned `settings` for the name,
and the destination's Avatar uploader and selector for the prepared image.
Read back each saved value before continuing. For existing independent custody
connected to official play, use `receipt: {instanceId}` from the destination's
authenticated `onboarding/status`. The Site keeps its own Avatar. A newly
created official Matie uses the default Avatar unless the owner also chooses to
send the current appearance separately. For a fully self-hosted existing Matie run
`finish --input <reuse.json>` with `{"reuseExisting":true}` after verification.

**New self-hosted Site:** read `runtime --path travel/config`, then save the
configuration through `runtime --path travel/config --input <config.json>` with
`city` set to the creation city. Preserve its current version, rules and showcase
setting. Keep the current city when reusing a Site. Skip Matestable account
setup for standalone play. The personal runtime holds Taste, chat and its own
game. Standalone play has no official number or main-site private grant.

`remote` and `runtime` require `--output <new-private-file>` to keep replies,
archives and credentials out of console/progress output. For writes use the same
`--request-id <uuid>` on retry. Read actual state after a lost response; do not
assume every operation is idempotent.

## Verify and return

Check the owner, Taste custody and destination. Test returning and resuming
without duplicating the Matie, memory, account or number. Hosted Taste can open
the Playground as soon as signed activation succeeds. Run the first meal step in Matie Taste after setup. For an independent runtime, `onboarding/status` verifies a
saved reply from the configured model after import.

Run `finish`. Official and connected readiness checks the verified account,
active handoff, current game destination and official number. Independent
custody also requires a verified reply from the configured model. A new import
also checks its signed source release and matching activated import. Only success
exposes the destination on the status page. The live command reports this result
to the open page. Send the same verified Playground URL in the Agent conversation.

On interruption: run `status`, `account-status`, the target's status and transfer
status; reuse IDs and `resume --id <transfer-id>` for the original archive. Cancel
an **unreleased** move with `cancel --id ...` to restore source writes. Never cancel
a released source, enable both copies, or use disaster recovery to skip activation.
Keep errors/waiting truthful and retain already working resources. Local testing
never verifies production mail delivery, X provider availability or deployment.
