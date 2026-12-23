# Owner-local ChatGPT plan access

The Node-only `@matestable/matie-server-sdk/codex/local` export implements Matie's own local authorization and stateless text-model adapter. It uses the official Sign in with ChatGPT open-source flow. It does not read Codex/ChatGPT credential files, copy account tokens into a Site, or reuse a general assistant conversation.

This adapter is part of the required Codex/ChatGPT subscription route. The personal Site uses the owner-approved outbound runner described below. Local protocol verification does not establish actual owner consent, model eligibility or deployed connectivity; selecting subscription mode is **not** proof of those requirements. The default OpenAI-compatible endpoint/model remains unchanged. Claude authorization is optional and separate.

## Where it runs

Run this module on the owner's computer as part of the open-source Matie runtime. Do not import it into a browser or Worker entry point. The official documentation distinguishes local/open-source use from remotely hosted/commercial services; this implementation does not assume remote service eligibility.

The host supplies an absolute private data directory belonging only to Matie. The adapter rejects an occupied directory from another application, protects its own directory/file permissions, writes atomically, and serializes rotating-token refresh across local processes. Keep this directory outside the repository, Site files, exports, telemetry and support transcripts. Never show credential records in a UI or print them in diagnostics.

## Public SDK interface

```ts
import { LocalChatGPTPlan } from "@matestable/matie-server-sdk/codex/local";

const plan = await LocalChatGPTPlan.open({ directory: absoluteMatieDataDirectory });
const connection = await plan.signIn({
  signal,
  openAuthorization: url => openInTheOwnerBrowser(url),
});
const models = await plan.models(connection.activeProfileId!);
const model = plan.model(ownerSelectedModelSlug, connection.activeProfileId!);

for await (const text of model({ instructions: culinaryInstructions, messages }, signal)) {
  displayText(text);
}
```

- `status()` returns the active connection and profile IDs, labels, email, credential presence and granted plan-usage permission. It never returns tokens or client IDs. Permission/status alone does not prove inference access.
- `signIn({profileId?, label?, reconsent?, signal?, openAuthorization})` starts the loopback listener before exposing its authorization URL. For reconnection, supply the saved profile ID. Complete a new registration before making it active. Browser login/consent is always performed by the owner.
- `selectProfile(id)` changes the active local connection. Account registrations remain distinct even if they have the same email. Models must be refreshed after switching.
- `models(profileId?)` returns the selected account's visible model slugs/names, in server order. It selects no default and proves no model entitlement.
- `model(slug, profileId?)` returns the same `PersonalTextModel` interface used by Matie services. Pass an explicit chosen slug. It accepts text and optional images or PDFs attached to the current user message, with a 110-second request budget and a 60,000-character output guard. The chosen model must support the attached format. It never falls back to another model or billing route.
- `signOut(profileId?)` attempts remote renewable-session revocation, then clears that local credential set while preserving its registration/host identity. If `revocationConfirmed` is false, tell the owner to check ChatGPT Settings; do not describe remote access as revoked.

`fetch` and `now` options are host adapters for controlled runtime integration and testing. They are never accepted from a remote Site request. Do not supply an untrusted transport or use them to redirect the owner's credentials.

## Command-line interface

The installed package provides `matie-plan`. The default connection directory is `~/.config/matie/chatgpt-plan`; `--directory` selects another dedicated directory. Use an exact supported registry release or an explicitly identified local candidate; preserve the selected dependency lockfile.

```sh
matie-plan status
matie-plan connect
matie-plan models
matie-plan verify --model <owner-selected-slug>
matie-plan disconnect
```

`connect` prints an authorization link and waits for the owner to finish in the browser. It omits optional ID-token/email hints from printed links. The listener validates state, nonce, PKCE, the issued client ID and signed identity. Never paste the returned callback or credential file into chat.

Use `--profile <id>` to reconnect, inspect models for, select or disconnect a saved connection. `verify` makes one short real request using that account's plan allowance. A completed response verifies only that request/model. `run --model <slug>` reads one bounded JSON object with `instructions` and `messages` from standard input and emits JSON-line text events followed by `completed`; on error it exits nonzero without a completed event. Treat partial text as unfinished.

## Connect a personal Site

The Site and local runtime are separate principals. Site sign-in authorizes owner
management; a revocable `Matie-Runner-Key` authorizes only prepared model jobs.
ChatGPT grants remain on the owner's computer. A private Sites deployment may
also require supported platform service access; this grants no Matie identity.
Never reuse maintenance keys, browser cookies or model tokens for either role.

1. Complete `matie-plan connect` locally. The owner performs provider login and
   plan-usage consent. Use `models` to inspect what that account offers.
2. Run `matie-plan pair --site https://your-site.example --label "My computer"`.
   It prints a five-minute code and the Site's Connections & models URL. The
   owner enters that code and confirms the matching computer in the Site.
3. Run `matie-plan serve --site https://your-site.example`. It binds the chosen
   local account for this process; `--profile <id>` chooses an explicit account.
4. In Connections & models, select **Chat model → Local plan**, that computer and
   an offered model, then save. No model is selected automatically.
5. Keep the local process running. Use **Test connection** with the owner’s
   approval. This sends a small request through the saved computer and model
   without chat history or Taste. Complete a real Site chat, refresh to verify
   persistence, then verify an independent meal decision. Inspect usage errors
   separately from transport status. Neither online status nor a listed model
   proves available allowance.

For an existing Sites service credential, pass `--site-access <private-file>`
to `pair`. Its JSON shape is `{ "origin": "https://your-site.example", "token":
"<existing-service-token>" }`. Store it outside the project with owner-only file
permissions; never print it. The CLI saves the origin-bound credential and
runner secret in Matie's private directory. It rejects origin mismatches and
redirects; only the exact Site receives `OAI-Sites-Authorization: Bearer ...`.
The runtime does not create or rotate platform access or change Site audience.
Use only the hosting platform's supported service access. A deployed private
Site must be verified with that access before promising an unattended flow.

The Node-only `codex/runner` export provides `LocalRunnerTransport` and
`runLocalModelTasks`. The `codex/runner/storage` export provides private file
helpers. Use `model/runner` for the server broker; it is compatible with Worker
storage adapters and contains no local OAuth/file-storage code. The server's
chat, independent JTBD, maintenance and game-text services choose this broker
when the persisted model mode is `codex`. Their validation and revision checks
still apply to its output. Images retain their separate provider connection.

## Prepared-job protocol

The default HTTP paths and schemas are in [OpenAPI](openapi.json). All responses
are private and non-cacheable. Owner operations are `GET /codex/status`,
`POST /codex/pair/decide` and `POST /codex/revoke`; pairing starts and polls under
`/codex/pair/start` and `/codex/pair/poll`. After approval, only
`/codex/runner/pulse`, `/codex/runner/claim` and `/codex/runner/publish` accept the
runner header. The owner MCP exposes `matie_model_connection_status` for safe
status only; it does not expose approval, credentials or prepared job payloads.

- A connection supports one live process. Heartbeats run every five seconds;
  availability expires after twenty seconds. An active job lease lasts fifteen
  seconds and is renewed by the heartbeat. A prepared job expires after one
  hundred seconds. At most three jobs wait/run on one connection.
- Every task is bound to owner, connection, process, account, selected model and
  purpose. Changing those settings, revoking the connection, cancelling the
  caller or losing a lease rejects stale results. Retained read-only Taste
  blocks Taste tasks; independent game text can still use the selected model.
- Claim with a fresh UUID. Repeat the same claim ID after uncertain delivery;
  never restart inference automatically after an expired lease. Results are
  full snapshots with consecutive sequences starting at one. Repeat the exact
  payload after a lost acknowledgement; changing the same sequence conflicts.
- The runner can send `Prefer: wait=4` on a claim to wait up to four seconds for
  new work. A claim without this preference returns immediately. Older Sites
  can ignore the header. Empty responses retain the existing polling interval,
  including time already spent waiting for the response.
- The local process reads model output while uploading the previous snapshot.
  It skips the opening JSON field and incomplete Markdown markers when
  sending the first readable text, combines intervening deltas and
  waits for the last acknowledgement before publishing a terminal state.
  A Site can wake a waiting reader after a database commit. The reader checks
  the stored job and its authorization on every wake. If the two requests land
  on different workers, timed reads still pick up changes.
- An idle computer retries a temporary network failure up to four times with
  the same session and claim. This never retries inference. Revocation or
  an authentication error stops the connection immediately.
- Update both the Site's server SDK and the computer running `matie-plan serve`
  for the lowest latency. Restart the local process after updating it.
  Existing pairing, JSON payloads and database tables are unchanged.
- A paired computer receives the prepared instructions, conversation context
  and the current user message, including any images or PDFs attached to it.
  The Site stores file references in the job and resolves them on claim.
  Prepared JSON with references is limited to 250,000 UTF-8 bytes. The claim
  response allows 13,000,000 bytes including encoded files. Each runner POST
  is limited to 400,000 bytes. Completed output must contain text and is
  limited to 60,000 characters.
  The Site checks and persists the domain result, then clears temporary context
  and reply from the task row. Abandoned task payloads expire logically and are
  removed opportunistically by later model work; there is no platform cron.
- Provider errors stop the attempt without an API-key fallback or automatic
  second inference. Stop the process to go offline. Site **Disconnect** revokes
  only that Site's runner key; `matie-plan disconnect` revokes the separate
  ChatGPT session when the provider confirms it.

For Agent schedules, start the local runner before triggering protected Site
maintenance, keep it alive until the bounded task finishes, and stop it after
completion. `serve --once` handles at most one model job or waits thirty seconds
for work; a multi-step maintenance task may require several jobs, so do not use
that option as a promise of completing an entire maintenance run. The scheduler
must run on a machine with the owner's local connection and supported Site
service access. Never embed keys, OAuth grants or private Taste in its prompt.

## Request and failure contract

Requests use POST at https://api.openai.com/v1/responses with `store:false` and `stream:true`.
Chat claims can include an optional `replyFormat` alongside `job`. The local
runner recognizes `conversation` and `advice`. It selects a locally defined
strict output schema with the reply first. Read-only comparisons stream
inside the reply so the final comparison arrives progressively. Older runners
can still read the original job, and claims without a format keep the
original request. The Site validates the completed response and checks
all proposed Taste changes before saving. A failed stream never triggers
an automatic second inference.
Matie sends explicit instructions, prepared user and assistant messages, and
up to three images or PDFs of up to 3 MiB each on the last user message.
The adapter sends file data inline. It omits host history, tools, previous
response IDs and conversation IDs. Model availability and supported inputs
depend on the selected account and model. A successful text probe verifies
text access only. Test a supported file separately with the owner's approval.

The plan route does not support `max_output_tokens`; the usual compatible-model token setting is not an enforced limit here. The runtime applies elapsed-time and output-size guards and does not infer a monetary allowance. The owner manages plan/app limits at [ChatGPT Settings → Usage](https://chatgpt.com/settings/usage).

A stream succeeds only after a completed terminal event and nonempty text. Interrupted/incomplete/failed streams, including a usage-limit error after text has begun, remain failures. A selected-account change or disconnection prevents accepting a result under the old implicit connection. Temporary refresh failures preserve credentials; terminal refresh errors clear unusable tokens and require sign-in using the same registration. Declined plan permission never enables inference. No error triggers API-key billing.

## Sources and evidence

See the OpenAI guidance for the plan and model formats.

- [Open-source plan usage and eligibility](https://developers.openai.com/siwc/token-sharing-open-source)
- [Registration, loopback callback and identity verification](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [Accounts, refresh, revocation and local storage](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)
- [File inputs](https://developers.openai.com/api/docs/guides/pdf-files)
- [Models and completed inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [Preview request limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

Tests exercise a real loopback listener and real JWT signature verification with synthetic OAuth/model endpoints. They do not establish account eligibility, live consent, deployed Site connectivity or real inference. Those are separate required product acceptance checks.
